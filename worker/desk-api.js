// Reads and writes posts for the editor in js/desk.js. index.js has already checked the login.
//
//   GET    /desk/api/posts                 every post, without its text
//   POST   /desk/api/posts                 a new post, always private
//   GET    /desk/api/posts/1               one post with its text
//   PUT    /desk/api/posts/1               save title, text and tag
//   DELETE /desk/api/posts/1               delete the post and its earlier drafts
//   GET    /desk/api/posts/1/versions      its earlier drafts
//   PUT    /desk/api/posts/1/visibility    make it public or private
//   GET    /desk/api/export                everything, as one file
import { TAGS } from "./pages.js";

const MAX_TITLE = 200;
const MAX_BODY = 500_000; // characters, about the length of a whole novel

export async function deskApi(request, env, path) {
  const { method } = request;
  const db = env.DB;

  // The browser would send the owner's login along with a request started by another website. Changes are
  // only accepted when they come from this site.
  if (method !== "GET" && request.headers.get("Origin") !== new URL(request.url).origin) {
    return problem(403, "That request came from another site.");
  }

  if (path === "/desk/api/export" && method === "GET") return exportAll(db);

  if (path === "/desk/api/posts") {
    if (method === "GET") {
      const { results } = await db
        .prepare("SELECT id, slug, title, tag, visibility, updated_at FROM posts ORDER BY updated_at DESC, id DESC")
        .all();
      return Response.json(results);
    }
    if (method === "POST") return createPost(request, db);
  }

  const match = path.match(/^\/desk\/api\/posts\/(\d+)(\/versions|\/visibility)?$/);
  if (!match) return problem(404, "Not found.");
  const id = Number(match[1]);
  const action = `${method} ${match[2] ?? ""}`.trim();

  const post = await getPost(db, id);
  if (!post) return problem(404, "That post doesn't exist.");

  switch (action) {
    case "GET":
      return Response.json(post);
    case "PUT":
      return savePost(request, db, id);
    case "DELETE":
      await db.prepare("DELETE FROM posts WHERE id = ?").bind(id).run();
      return Response.json({ deleted: true });
    case "GET /versions": {
      const { results } = await db
        .prepare("SELECT id, title, body, saved_at FROM versions WHERE post_id = ? ORDER BY id DESC")
        .bind(id)
        .all();
      return Response.json(results);
    }
    case "PUT /visibility":
      return setVisibility(request, db, post);
    default:
      return problem(405, "That isn't possible here.");
  }
}

function getPost(db, id) {
  return db.prepare("SELECT * FROM posts WHERE id = ?").bind(id).first();
}

async function createPost(request, db) {
  const input = await readPost(request);
  if (input.error) return problem(400, input.error);

  const now = new Date().toISOString();
  // Visibility isn't mentioned, so the database's own default applies: private.
  const post = await db
    .prepare("INSERT INTO posts (title, body, tag, created_at, updated_at) VALUES (?, ?, ?, ?, ?) RETURNING *")
    .bind(input.title, input.body, input.tag, now, now)
    .first();
  return Response.json(post, { status: 201 });
}

async function savePost(request, db, id) {
  const input = await readPost(request);
  if (input.error) return problem(400, input.error);

  // A batch is all or nothing, so the old text can't be replaced without being kept.
  await db.batch([
    db
      .prepare(
        `INSERT INTO versions (post_id, title, body, saved_at)
         SELECT id, title, body, updated_at FROM posts WHERE id = ? AND (title <> ? OR body <> ?)`,
      )
      .bind(id, input.title, input.body),
    db
      .prepare("UPDATE posts SET title = ?, body = ?, tag = ?, updated_at = ? WHERE id = ?")
      .bind(input.title, input.body, input.tag, new Date().toISOString(), id),
  ]);
  return Response.json(await getPost(db, id));
}

// Publishing is separate from saving, so an ordinary save can never change who sees a post.
async function setVisibility(request, db, post) {
  const { visibility } = await readJson(request);

  if (visibility === "private") {
    // The address is dropped as well. It was made from the title, which is now private too.
    await db.prepare("UPDATE posts SET visibility = 'private', slug = NULL WHERE id = ?").bind(post.id).run();
  } else if (visibility === "public") {
    if (!post.title || !post.body.trim()) return problem(400, "Add a title and some text before publishing.");
    if (post.visibility !== "public") {
      const slug = await freeSlug(db, post);
      await db
        .prepare(
          "UPDATE posts SET visibility = 'public', slug = ?, published_at = COALESCE(published_at, ?) WHERE id = ?",
        )
        .bind(slug, new Date().toISOString(), post.id)
        .run();
    }
  } else {
    return problem(400, "A post is either public or private.");
  }
  return Response.json(await getPost(db, post.id));
}

// "Café, at last!" becomes "cafe-at-last". A number is added if another post has that address.
async function freeSlug(db, post) {
  const base =
    post.title
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "") // accents
      .toLowerCase()
      .replace(/['’]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .slice(0, 80)
      .replace(/^-+|-+$/g, "") || `post-${post.id}`;

  let slug = base;
  for (let number = 2; await db.prepare("SELECT 1 FROM posts WHERE slug = ?").bind(slug).first(); number++) {
    slug = `${base}-${number}`;
  }
  return slug;
}

async function exportAll(db) {
  const [posts, versions] = await db.batch([
    db.prepare("SELECT * FROM posts ORDER BY id"),
    db.prepare("SELECT * FROM versions ORDER BY id"),
  ]);
  const today = new Date().toISOString().slice(0, 10);
  // .gitignore and .assetsignore both skip files with this name, in case one lands in the repo folder.
  return new Response(JSON.stringify({ posts: posts.results, versions: versions.results }, null, 2), {
    headers: {
      "Content-Type": "application/json",
      "Content-Disposition": `attachment; filename="writing-export-${today}.json"`,
    },
  });
}

async function readPost(request) {
  const { title, body, tag } = await readJson(request);
  if (typeof title !== "string" || typeof body !== "string") return { error: "The title or text is missing." };
  if (title.length > MAX_TITLE) return { error: `Titles can be up to ${MAX_TITLE} characters.` };
  if (body.length > MAX_BODY) return { error: "That's too long for one post. Split it into parts." };
  if (!TAGS.includes(tag)) return { error: "Pick one of the tags." };
  return { title: title.trim(), body, tag };
}

// Anything that isn't a JSON object is treated as empty, and then fails the checks above.
async function readJson(request) {
  try {
    return Object(await request.json());
  } catch {
    return {};
  }
}

function problem(status, message) {
  return Response.json({ error: message }, { status });
}
