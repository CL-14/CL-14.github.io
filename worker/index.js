// The only server code on the site. Cloudflare runs it for /writing and /desk (see run_worker_first in
// wrangler.jsonc). Every other page is a plain file.
import { isOwner } from "./auth.js";
import { deskApi } from "./desk-api.js";
import { deskPage, listPage, postPage } from "./pages.js";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/"; // treat /writing/ and /writing the same

    // Everything under /desk goes through this one check, so a new desk feature can't forget it.
    if (path === "/desk" || path.startsWith("/desk/")) {
      if (!(await isOwner(request, env))) return secure(new Response("This page is private.", { status: 403 }));
      if (path === "/desk") return secure(html(deskPage()));
      return secure(await deskApi(request, env, path));
    }

    if (request.method === "GET" || request.method === "HEAD") {
      if (path === "/writing") return secure(html(listPage(await publicPosts(env))));

      const slug = path.match(/^\/writing\/([a-z0-9-]+)$/)?.[1];
      const post = slug && (await publicPost(env, slug));
      if (post) return secure(html(postPage(post)));
    }

    // Anything else gets the normal file, or the 404 page. A private post ends up here too, so it looks
    // exactly like a post that doesn't exist.
    return env.ASSETS.fetch(request);
  },
};

// These are the only two queries that visitors can trigger, and both ask for public posts only.
async function publicPosts(env) {
  const { results } = await env.DB.prepare(
    "SELECT slug, title, tag, published_at FROM posts WHERE visibility = 'public' ORDER BY published_at DESC, id DESC",
  ).all();
  return results;
}

function publicPost(env, slug) {
  return env.DB.prepare("SELECT title, body, tag, published_at FROM posts WHERE visibility = 'public' AND slug = ?")
    .bind(slug)
    .first();
}

function html(body) {
  return new Response(body, { headers: { "Content-Type": "text/html; charset=utf-8" } });
}

// The _headers file only covers plain files, so pages made here set the same headers themselves.
function secure(response) {
  const { headers } = response;
  headers.set(
    "Content-Security-Policy",
    "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  );
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("Cache-Control", "no-store"); // making a post private takes effect at once
  headers.set("X-Robots-Tag", "noindex"); // asks search engines to stay away; remove to be found
  return response;
}
