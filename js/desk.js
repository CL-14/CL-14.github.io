// The editor at /desk. This file is public like the rest of the site's code, but it holds no writing:
// posts come from /desk/api, which only answers the owner.
import { diffWords } from "./diff.js";
import { renderMarkdown } from "./markdown.js";

const $ = (id) => document.getElementById(id);
const fields = { title: $("title"), tag: $("tag"), body: $("body") };

let post = null; // the open post as the server knows it, or null for one that was never saved
let saved = readFields(); // what the fields held at the last save, used to spot unsaved changes
let drafts = [];
let busy = false;

// ---------- Talking to the server ----------

async function api(path, method = "GET", data) {
  let response;
  try {
    response = await fetch(`/desk/api/${path}`, {
      method,
      headers: data && { "Content-Type": "application/json" },
      body: data && JSON.stringify(data),
      redirect: "manual", // an expired login answers with a redirect to the login page
    });
  } catch {
    throw new Error("Couldn't reach the site. Your text is still here, so try again in a moment.");
  }
  if (response.type === "opaqueredirect" || response.status === 403) {
    throw new Error("Your login ran out. Your text is still here: open /desk in a new tab, log in, then try again.");
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error ?? "Something went wrong on the server. Your text is still here.");
  return result;
}

// Runs one action at a time, and shows any error under the buttons.
async function run(message, action) {
  if (busy) return;
  busy = true;
  setStatus(message);
  updateButtons();
  try {
    setStatus((await action()) ?? "");
  } catch (error) {
    setStatus(error.message, true);
  } finally {
    busy = false;
    updateButtons();
  }
}

// ---------- Showing things ----------

function readFields() {
  return { title: fields.title.value, tag: fields.tag.value, body: fields.body.value };
}

function isDirty() {
  const now = readFields();
  return Object.keys(now).some((key) => now[key] !== saved[key]);
}

function setStatus(message, isError = false) {
  $("status").textContent = message;
  $("status").classList.toggle("error", isError);
}

function updateButtons() {
  const isPublic = post?.visibility === "public";
  const count = fields.body.value.match(/\S+/g)?.length ?? 0;

  $("words").textContent = count === 1 ? "1 word." : `${count} words.`;
  $("visibility").textContent = isPublic ? "Public" : "Private";
  $("visibility").classList.toggle("public", isPublic);
  $("save").textContent = isPublic ? "Save to public page" : "Save";
  $("publish").textContent = isPublic ? "Make private" : "Make public";

  $("save").disabled = busy || !isDirty();
  $("publish").disabled = busy || (!post && !isDirty());
  $("delete").disabled = busy || !post;
  $("show-drafts").disabled = busy || !post;
  $("restore").disabled = busy;
  $("new").disabled = busy;
  for (const button of $("posts").querySelectorAll("button")) button.disabled = busy;
}

// Puts a post in the editor. Null gives an empty one.
function show(next) {
  post = next;
  fields.title.value = post?.title ?? "";
  fields.tag.value = post?.tag ?? fields.tag.options[0].value;
  fields.body.value = post?.body ?? "";
  saved = readFields();
  setPreview(false);
  $("drafts").hidden = true;
  showAddress();
  markOpenPost();
  updateButtons();
}

function showAddress() {
  if (!post?.slug) {
    $("address").textContent = "Only you can see this.";
    return;
  }
  const link = document.createElement("a");
  link.href = `/writing/${post.slug}`;
  link.textContent = `/writing/${post.slug}`;
  $("address").replaceChildren(link);
}

function markOpenPost() {
  for (const button of $("posts").querySelectorAll("button")) {
    button.setAttribute("aria-current", String(Number(button.dataset.id) === post?.id));
  }
}

async function refreshList() {
  const posts = await api("posts");
  const items = posts.map((entry) => {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.id = entry.id;
    const title = document.createElement("strong");
    title.textContent = entry.title || "Untitled"; // textContent never runs HTML
    const details = document.createElement("span");
    details.textContent = `${entry.visibility === "public" ? "Public" : "Private"}, ${entry.tag}`;
    button.append(title, details);
    button.addEventListener("click", () => openPost(entry.id));

    const item = document.createElement("li");
    item.append(button);
    return item;
  });
  $("posts").replaceChildren(...items);
  markOpenPost();
}

function setPreview(on) {
  // renderMarkdown escapes everything in the post, so its result is safe to use as HTML.
  if (on) $("preview").innerHTML = renderMarkdown(fields.body.value);
  $("preview").hidden = !on;
  $("body-label").hidden = on;
  $("toggle-preview").setAttribute("aria-pressed", String(on));
  $("toggle-preview").textContent = on ? "Back to writing" : "Preview";
}

function showDiff() {
  const draft = drafts[$("draft").selectedIndex];
  if (!draft) return;
  const elements = { same: "span", cut: "del", added: "ins" };
  const pieces = diffWords(`${draft.title}\n\n${draft.body}`, `${fields.title.value}\n\n${fields.body.value}`);
  $("diff").replaceChildren(
    ...pieces.map(({ type, text }) => {
      const element = document.createElement(elements[type]);
      element.textContent = text;
      return element;
    }),
  );
}

// ---------- Actions ----------

function mayDiscard() {
  return !isDirty() || confirm("You have unsaved changes. Leave them behind?");
}

function openPost(id) {
  if (busy || !mayDiscard()) return;
  setLocked(true); // so nothing typed while it loads gets lost
  run("Opening…", async () => show(await api(`posts/${id}`))).finally(() => setLocked(false));
}

function setLocked(locked) {
  fields.title.readOnly = locked;
  fields.body.readOnly = locked;
  fields.tag.disabled = locked;
}

async function save() {
  const sent = readFields(); // typing can continue during the save, so remember exactly what was sent
  post = post ? await api(`posts/${post.id}`, "PUT", sent) : await api("posts", "POST", sent);
  saved = sent;
  $("drafts").hidden = true; // there may be a new draft to compare with
  showAddress();
}

function saveNow() {
  if (!isDirty()) return;
  run("Saving…", async () => {
    await save();
    await refreshList();
    return "Saved.";
  });
}

$("save").addEventListener("click", saveNow);

$("new").addEventListener("click", () => {
  if (!mayDiscard()) return;
  show(null);
  setStatus("");
  fields.title.focus();
});

$("publish").addEventListener("click", () => {
  const goingPublic = post?.visibility !== "public";
  if (goingPublic && !confirm("Make this public? Anyone with the link will be able to read it.")) return;
  run(goingPublic ? "Publishing…" : "Making it private…", async () => {
    // Going public saves first, so what you see is what gets published. Going private leaves the text alone.
    if (goingPublic && isDirty()) await save();
    post = await api(`posts/${post.id}/visibility`, "PUT", { visibility: goingPublic ? "public" : "private" });
    showAddress();
    await refreshList();
    return goingPublic ? "It's public now." : "It's private again.";
  });
});

$("delete").addEventListener("click", () => {
  if (!confirm("Delete this post and all its earlier drafts? This can't be undone.")) return;
  run("Deleting…", async () => {
    await api(`posts/${post.id}`, "DELETE");
    show(null);
    await refreshList();
    return "Deleted.";
  });
});

$("toggle-preview").addEventListener("click", () => setPreview($("preview").hidden));

$("show-drafts").addEventListener("click", () => {
  if (!$("drafts").hidden) {
    $("drafts").hidden = true;
    return;
  }
  run("Finding drafts…", async () => {
    drafts = await api(`posts/${post.id}/versions`);
    if (!drafts.length) return "No earlier drafts yet. One is kept each time you save a change.";
    $("draft").replaceChildren(
      ...drafts.map((draft) => {
        const date = new Date(draft.saved_at);
        return new Option(date.toLocaleString("en-IE", { dateStyle: "medium", timeStyle: "short" }));
      }),
    );
    $("draft").selectedIndex = drafts.length - 1; // start with the first draft, where the most has changed
    showDiff();
    $("drafts").hidden = false;
  });
});

$("draft").addEventListener("change", showDiff);

$("restore").addEventListener("click", () => {
  if (!mayDiscard()) return;
  const draft = drafts[$("draft").selectedIndex];
  fields.title.value = draft.title;
  fields.body.value = draft.body;
  setPreview(false);
  showDiff();
  updateButtons();
  setStatus("The draft is in the editor. Save to keep it.");
});

for (const field of Object.values(fields)) field.addEventListener("input", updateButtons);

// Ctrl+S, or Cmd+S on a Mac
document.addEventListener("keydown", (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
    event.preventDefault();
    saveNow();
  }
});

// The browser asks before closing a tab with unsaved work.
window.addEventListener("beforeunload", (event) => {
  if (isDirty()) event.preventDefault();
});

show(null);
run("Loading…", refreshList);
