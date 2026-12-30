// Turns Markdown into HTML. Used by the server for public posts and by the desk for its preview, so both
// always match. All text is escaped, so a post can't add its own HTML or scripts to the page.

export function escapeHtml(text) {
  const codes = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return text.replace(/[&<>"']/g, (character) => codes[character]);
}

const FENCE = /^```/;
const BREAK = /^\s*(?:(?:\*\s*){3,}|(?:-\s*){3,})$/; // *** or --- or * * *, for a change of scene
const HEADING = /^(#{1,3})\s+(.+)$/;
const QUOTE = /^>\s?/;
const BULLET = /^[-*]\s+/;
const NUMBER = /^\d{1,2}\.\s+/;

export function renderMarkdown(source) {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const html = [];
  let i = 0;

  // Takes lines for as long as they match, and removes the marker from each.
  const takeWhile = (marker) => {
    const taken = [];
    while (i < lines.length && marker.test(lines[i]) && !BREAK.test(lines[i])) {
      taken.push(lines[i++].replace(marker, ""));
    }
    return taken;
  };
  const listItems = (marker) => takeWhile(marker).map((item) => `<li>${inline(item)}</li>`).join("");

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
    } else if (FENCE.test(line)) {
      const code = [];
      for (i++; i < lines.length && !FENCE.test(lines[i]); i++) code.push(lines[i]);
      i++; // the closing fence
      html.push(`<pre><code>${escapeHtml(code.join("\n"))}</code></pre>`);
    } else if (BREAK.test(line)) {
      html.push("<hr>");
      i++;
    } else if (HEADING.test(line)) {
      const [, marks, text] = line.match(HEADING);
      const level = marks.length + 1; // the post's title is already the h1
      html.push(`<h${level}>${inline(text)}</h${level}>`);
      i++;
    } else if (QUOTE.test(line)) {
      html.push(`<blockquote>${renderMarkdown(takeWhile(QUOTE).join("\n"))}</blockquote>`);
    } else if (BULLET.test(line)) {
      html.push(`<ul>${listItems(BULLET)}</ul>`);
    } else if (NUMBER.test(line)) {
      html.push(`<ol start="${parseInt(line, 10)}">${listItems(NUMBER)}</ol>`);
    } else {
      // A paragraph runs until an empty line or another kind of block. Single line breaks are kept.
      const paragraph = [];
      while (i < lines.length && lines[i].trim() && !startsBlock(lines[i])) paragraph.push(lines[i++]);
      html.push(`<p>${paragraph.map(inline).join("<br>")}</p>`);
    }
  }
  return html.join("\n");
}

function startsBlock(line) {
  return [FENCE, BREAK, HEADING, QUOTE, BULLET, NUMBER].some((pattern) => pattern.test(line));
}

// In order: \* escape, `code`, [link](address), **bold**, *italic*, _italic_
const INLINE =
  /\\([\\`*_[\]#>-])|`([^`]+)`|\[([^\]]+)\]\(((?:[^()\s]|\([^()\s]*\))+)\)|\*\*(.+?)\*\*(?!\*)|\*([^*\s](?:[^*]*[^*\s])?)\*|(?<!\w)_([^_]+)_(?!\w)/g;

function inline(text) {
  let html = "";
  let end = 0;
  for (const match of text.matchAll(INLINE)) {
    const [whole, escaped, code, label, address, bold, star, underscore] = match;
    html += escapeHtml(text.slice(end, match.index));
    end = match.index + whole.length;

    if (escaped) html += escapeHtml(escaped);
    else if (code) html += `<code>${escapeHtml(code)}</code>`;
    else if (label) html += link(label, address, whole);
    else if (bold) html += `<strong>${inline(bold)}</strong>`;
    else html += `<em>${inline(star ?? underscore)}</em>`;
  }
  return html + escapeHtml(text.slice(end));
}

// Only web, email and same-site links. Others (such as javascript:) stay as plain text.
function link(label, address, whole) {
  if (!/^(https?:\/\/|mailto:|\/(?!\/))/i.test(address)) return escapeHtml(whole);
  return `<a href="${escapeHtml(address)}">${inline(label)}</a>`;
}
