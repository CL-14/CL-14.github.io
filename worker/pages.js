// The HTML for the public writing pages and for the desk.
import { escapeHtml, renderMarkdown } from "../js/markdown.js";

// To add a tag, add it here and in a new file in migrations/ (the database checks it too).
export const TAGS = ["daily life", "interesting things", "books"];

export function listPage(posts) {
  const items = posts.map(
    (post) => `
        <li>
          <a href="/writing/${post.slug}">${escapeHtml(post.title)}</a>
          ${details(post)}
        </li>`,
  );
  return publicPage(
    "Writing",
    `<h1>Writing</h1>
      <p>I'm learning to write by doing it: daily life, things I find interesting, and the books I read.</p>
      ${items.length ? `<ul class="posts">${items.join("")}\n      </ul>` : "<p>Nothing here yet.</p>"}`,
  );
}

export function postPage(post) {
  return publicPage(
    post.title,
    `<article>
        <h1>${escapeHtml(post.title)}</h1>
        ${details(post)}
        <div class="prose">${renderMarkdown(post.body)}</div>
      </article>
      <p class="links"><a href="/writing">All writing</a></p>`,
  );
}

// Hidden until js/theme.js is ready, since it does nothing without it.
const THEME_BUTTON = '<button id="theme" type="button" hidden></button>';

// The desk starts empty. js/desk.js fetches the posts and fills it in.
export function deskPage() {
  const options = TAGS.map((tag) => `<option>${tag}</option>`).join("");
  return page(
    "Desk",
    `<header class="top">
      <a class="name" href="/">Antonio Cruel</a>
      <nav aria-label="Main">
        <a href="/writing">Public writing</a>
        <a href="/desk/api/export" download>Export everything</a>
        ${THEME_BUTTON}
      </nav>
    </header>
    <main class="desk">
      <section class="shelf" aria-label="Posts">
        <button id="new" type="button">New post</button>
        <ul id="posts"></ul>
      </section>

      <section class="editor" aria-label="Editor">
        <p class="state"><strong id="visibility"></strong> <span id="address"></span></p>
        <label>Title <input id="title" maxlength="200" autocomplete="off" /></label>
        <label>Tag <select id="tag">${options}</select></label>
        <label id="body-label">Text <textarea id="body" rows="20" spellcheck="true"></textarea></label>
        <div id="preview" class="prose" hidden></div>
        <p class="hint">
          <span id="words"></span> Markdown works: **bold**, *italic*, # heading, &gt; quote, - list, --- for a scene break.
        </p>

        <div class="actions">
          <button id="save" type="button" class="main-action">Save</button>
          <button id="toggle-preview" type="button" aria-pressed="false">Preview</button>
          <button id="show-drafts" type="button">Earlier drafts</button>
          <button id="publish" type="button"></button>
          <button id="delete" type="button">Delete</button>
        </div>
        <p id="status" role="status"></p>

        <section id="drafts" hidden>
          <h2>Earlier drafts</h2>
          <label>Compare with <select id="draft"></select></label>
          <p class="hint"><del>Struck out</del> is what you cut since that draft. <ins>Highlighted</ins> is what you added.</p>
          <div id="diff"></div>
          <button id="restore" type="button">Put this draft back in the editor</button>
        </section>
      </section>
    </main>
    <script type="module" src="/js/desk.js"></script>`,
  );
}

function publicPage(title, content) {
  return page(
    `${title}, Antonio Cruel`,
    `<a class="skip" href="#main">Skip to content</a>
    <header class="top">
      <a class="name" href="/">Antonio Cruel</a>
      <nav aria-label="Main"><a href="/writing">Writing</a>${THEME_BUTTON}</nav>
    </header>
    <main id="main" class="writing">
      ${content}
    </main>`,
  );
}

function page(title, content) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(title)}</title>
    <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
    <link rel="stylesheet" href="/style.css" />
    <link rel="stylesheet" href="/writing.css" />
    <script src="/js/theme.js"></script>
  </head>
  <body>
    ${content}
  </body>
</html>`;
}

function details(post) {
  const date = new Date(post.published_at).toLocaleDateString("en-IE", {
    dateStyle: "long",
    timeZone: "Europe/Dublin",
  });
  return `<p class="details">${date}, ${escapeHtml(post.tag)}</p>`;
}
