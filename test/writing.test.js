// Run with: node --test
// Uses Node's built-in test runner and an in-memory SQLite database, so there is nothing to install.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, test } from "node:test";
import { diffWords } from "../js/diff.js";
import { renderMarkdown } from "../js/markdown.js";
import worker from "../worker/index.js";

const SITE = "https://site.test";
const OWNER = "owner@example.com";
const RSA = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };

// ---------- Stand-ins for Cloudflare ----------

const newKeys = () =>
  crypto.subtle.generateKey({ ...RSA, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) }, true, [
    "sign",
    "verify",
  ]);
const accessKeys = await newKeys();
const strangerKeys = await newKeys();
const publicJwk = { ...(await crypto.subtle.exportKey("jwk", accessKeys.publicKey)), kid: "key-1" };

// The only outside request the code makes is for Access's public keys.
globalThis.fetch = async (address) => {
  assert.equal(address, "https://team.cloudflareaccess.com/cdn-cgi/access/certs");
  return Response.json({ keys: [publicJwk] });
};

// Gives SQLite the same methods as Cloudflare's D1.
function fakeD1() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(readFileSync(new URL("../migrations/0001_writing.sql", import.meta.url), "utf8"));
  const prepare = (sql, values = []) => ({
    bind: (...next) => prepare(sql, next),
    first: async () => sqlite.prepare(sql).get(...values) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...values) }),
    run: async () => sqlite.prepare(sql).run(...values),
  });
  return { prepare, batch: (statements) => Promise.all(statements.map((statement) => statement.all())) };
}

let env;
beforeEach(() => {
  env = {
    DB: fakeD1(),
    ASSETS: { fetch: async () => new Response("the 404 page", { status: 404 }) },
    ACCESS_TEAM: "team",
    ACCESS_AUD: "desk-app",
    OWNER_EMAIL: OWNER,
  };
});

// ---------- Helpers ----------

async function token(changes = {}, { keys = accessKeys, header = { alg: "RS256", kid: "key-1" } } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const claims = {
    iss: "https://team.cloudflareaccess.com",
    aud: ["desk-app"],
    email: OWNER,
    nbf: now - 10,
    exp: now + 600,
    ...changes,
  };
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const content = `${encode(header)}.${encode(claims)}`;
  const signature = await crypto.subtle.sign(RSA, keys.privateKey, Buffer.from(content));
  return `${content}.${Buffer.from(signature).toString("base64url")}`;
}

function send(path, { method = "GET", data, jwt, origin = SITE, site = SITE } = {}) {
  const headers = {};
  if (jwt) headers["Cf-Access-Jwt-Assertion"] = jwt;
  if (method !== "GET" && origin) headers.Origin = origin;
  return worker.fetch(new Request(site + path, { method, headers, body: data && JSON.stringify(data) }), env);
}

async function asOwner(path, method, data) {
  const response = await send(`/desk/api/${path}`, { method, data, jwt: await token() });
  return { status: response.status, body: await response.json() };
}

const draft = { title: "A quiet Tuesday", body: "SECRET-TEXT on the bus.", tag: "daily life" };
const setVisibility = (id, visibility) => asOwner(`posts/${id}/visibility`, "PUT", { visibility });

// ---------- Who gets in ----------

test("the owner can open the desk", async () => {
  assert.equal((await send("/desk", { jwt: await token() })).status, 200);
});

test("nobody else can open the desk or its data", async () => {
  await asOwner("posts", "POST", draft);
  const past = Math.floor(Date.now() / 1000) - 60;
  const [header, , signature] = (await token()).split(".");
  const forged = Buffer.from(JSON.stringify({ email: OWNER, aud: "desk-app", exp: 9e9 })).toString("base64url");

  const badTokens = {
    "no token": undefined,
    nonsense: "abc",
    "wrong person": await token({ email: "someone@example.com" }),
    "no email": await token({ email: undefined }),
    expired: await token({ exp: past }),
    "never expires": await token({ exp: undefined }),
    "not valid yet": await token({ nbf: past + 9999 }),
    "another app": await token({ aud: ["other-app"] }),
    "another team": await token({ iss: "https://evil.cloudflareaccess.com" }),
    "signed by a stranger": await token({}, { keys: strangerKeys }),
    "changed after signing": `${header}.${forged}.${signature}`,
    "no signature": await token({}, { header: { alg: "none", kid: "key-1" } }),
    "unknown key": await token({}, { header: { alg: "RS256", kid: "key-2" } }),
  };
  for (const [name, jwt] of Object.entries(badTokens)) {
    for (const path of ["/desk", "/desk/", "/desk/api/posts", "/desk/api/posts/1", "/desk/api/export"]) {
      const response = await send(path, { jwt });
      assert.equal(response.status, 403, `${name} on ${path}`);
      assert.ok(!(await response.text()).includes("SECRET-TEXT"));
    }
  }
});

test("missing settings lock the desk instead of opening it", async () => {
  const jwt = await token();
  for (const name of ["ACCESS_TEAM", "ACCESS_AUD", "OWNER_EMAIL"]) {
    const value = env[name];
    delete env[name];
    assert.equal((await send("/desk", { jwt })).status, 403, name);
    env[name] = value;
  }
});

test("the development login only works on localhost", async () => {
  env.DEV_LOGIN = "yes";
  assert.equal((await send("/desk")).status, 403);
  assert.equal((await send("/desk", { site: "http://localhost:8787" })).status, 200);
});

test("other websites can't make changes with the owner's login", async () => {
  const jwt = await token();
  for (const origin of ["https://evil.test", null]) {
    const response = await send("/desk/api/posts", { method: "POST", data: draft, jwt, origin });
    assert.equal(response.status, 403);
  }
  assert.deepEqual((await asOwner("posts")).body, []);
});

// ---------- Private stays private ----------

test("a new post is private, even if the request asks for public", async () => {
  const { status, body } = await asOwner("posts", "POST", { ...draft, visibility: "public", slug: "sneaky" });
  assert.equal(status, 201);
  assert.equal(body.visibility, "private");
  assert.equal(body.slug, null);

  const list = await (await send("/writing")).text();
  assert.ok(!list.includes(draft.title));
  assert.equal((await send("/writing/sneaky")).status, 404);
  assert.equal((await send("/writing/a-quiet-tuesday")).status, 404);
});

test("publishing shows a post, and making it private hides it again", async () => {
  const { body: post } = await asOwner("posts", "POST", draft);
  await setVisibility(post.id, "public");
  assert.ok((await (await send("/writing")).text()).includes(draft.title));
  assert.ok((await (await send("/writing/a-quiet-tuesday")).text()).includes("SECRET-TEXT"));

  const { body: hidden } = await setVisibility(post.id, "private");
  assert.equal(hidden.slug, null);
  assert.ok(!(await (await send("/writing")).text()).includes(draft.title));

  // A hidden post must look the same as one that never existed.
  const [gone, never] = await Promise.all([send("/writing/a-quiet-tuesday"), send("/writing/never-existed")]);
  assert.equal(gone.status, never.status);
  assert.equal(await gone.text(), await never.text());
});

test("saving never changes who can see a post", async () => {
  const { body: post } = await asOwner("posts", "POST", draft);
  const { body: after } = await asOwner(`posts/${post.id}`, "PUT", { ...draft, visibility: "public" });
  assert.equal(after.visibility, "private");
});

test("earlier drafts of a public post don't appear on its page", async () => {
  const { body: post } = await asOwner("posts", "POST", draft);
  await asOwner(`posts/${post.id}`, "PUT", { ...draft, body: "The polished text." });
  await setVisibility(post.id, "public");
  const page = await (await send("/writing/a-quiet-tuesday")).text();
  assert.ok(page.includes("The polished text."));
  assert.ok(!page.includes("SECRET-TEXT"));
});

test("pages are never cached or indexed", async () => {
  const { headers } = await send("/writing");
  assert.equal(headers.get("Cache-Control"), "no-store");
  assert.equal(headers.get("X-Robots-Tag"), "noindex");
  assert.match(headers.get("Content-Security-Policy"), /default-src 'self'/);
});

// ---------- Writing and drafts ----------

test("a draft is kept when the text changes, and only then", async () => {
  const { body: post } = await asOwner("posts", "POST", draft);
  await asOwner(`posts/${post.id}`, "PUT", { ...draft, body: "Second draft." });
  await asOwner(`posts/${post.id}`, "PUT", { ...draft, body: "Second draft.", tag: "books" });
  const { body: versions } = await asOwner(`posts/${post.id}/versions`);
  assert.deepEqual(versions.map((version) => version.body), [draft.body]);
});

test("deleting a post deletes its drafts", async () => {
  const { body: post } = await asOwner("posts", "POST", draft);
  await asOwner(`posts/${post.id}`, "PUT", { ...draft, body: "Second draft." });
  await asOwner(`posts/${post.id}`, "DELETE");
  assert.deepEqual((await asOwner("export")).body, { posts: [], versions: [] });
});

test("two posts with the same title get different addresses", async () => {
  const slugs = [];
  for (let i = 0; i < 2; i++) {
    const { body: post } = await asOwner("posts", "POST", { ...draft, title: "Café, at last!" });
    slugs.push((await setVisibility(post.id, "public")).body.slug);
  }
  assert.deepEqual(slugs, ["cafe-at-last", "cafe-at-last-2"]);
});

test("bad input is refused", async () => {
  for (const data of [null, {}, { ...draft, tag: "other" }, { ...draft, title: "x".repeat(201) }]) {
    assert.equal((await asOwner("posts", "POST", data)).status, 400);
  }
  const { body: empty } = await asOwner("posts", "POST", { ...draft, body: " " });
  assert.equal((await setVisibility(empty.id, "public")).status, 400);
  assert.equal((await setVisibility(empty.id, "everyone")).status, 400);
});

// ---------- Markdown and comparing drafts ----------

test("Markdown is rendered", () => {
  const cases = {
    "One\ntwo": "<p>One<br>two</p>",
    "**bold** and *it*": "<p><strong>bold</strong> and <em>it</em></p>",
    "***both***": "<p><strong><em>both</em></strong></p>",
    "# Part one": "<h2>Part one</h2>",
    "* * *": "<hr>",
    "- a\n- b": "<ul><li>a</li><li>b</li></ul>",
    "> said": "<blockquote><p>said</p></blockquote>",
    "[w](https://e.org/a_(b))": '<p><a href="https://e.org/a_(b)">w</a></p>',
    "\\*not italic\\*": "<p>*not italic*</p>",
    "snake_case_name, 2 * 3 * 4": "<p>snake_case_name, 2 * 3 * 4</p>",
  };
  for (const [source, expected] of Object.entries(cases)) assert.equal(renderMarkdown(source), expected);
});

test("a post can't add its own HTML or scripts", () => {
  const attacks = [
    "<script>alert(1)</script>",
    "[x](javascript:alert(1))",
    '[x](https://e.org/"onclick="alert(1))',
    "`<img src=x onerror=alert(1)>`",
    "```\n</code><script>\n```",
  ];
  for (const attack of attacks) {
    const html = renderMarkdown(attack);
    assert.doesNotMatch(html, /<script|<img|href="javascript|"onclick/i, attack);
  }
});

test("comparing drafts finds what was cut and added", () => {
  assert.deepEqual(diffWords("I was very tired today", "I was tired again today"), [
    { type: "same", text: "I was " },
    { type: "cut", text: "very " },
    { type: "same", text: "tired " },
    { type: "added", text: "again " },
    { type: "same", text: "today" },
  ]);
  // A paragraph break stays unmarked when only the words around it change.
  assert.deepEqual(diffWords("So late.\n\nThe end.", "So early.\n\nThe end. Almost."), [
    { type: "same", text: "So " },
    { type: "cut", text: "late." },
    { type: "added", text: "early." },
    { type: "same", text: "\n\nThe end. " },
    { type: "added", text: "Almost." },
  ]);
  assert.deepEqual(diffWords("", ""), []);
});
