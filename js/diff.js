// Compares two drafts word by word. Returns pieces like { type: "same" | "cut" | "added", text: "..." }.

const MAX_CELLS = 25_000_000; // about 5,000 changed words on each side, or 50 MB of memory

export function diffWords(before, after) {
  const a = words(before);
  const b = words(after);

  // Most edits touch a small part, so skip the words that match at the start and the end.
  let start = 0;
  while (start < a.length && start < b.length && same(a[start], b[start])) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && same(a[endA - 1], b[endB - 1])) {
    endA--;
    endB--;
  }

  const pieces = [];
  const add = (type, text) => {
    if (!text) return;
    const last = pieces.at(-1);
    if (last?.type === type) last.text += text;
    else pieces.push({ type, text });
  };

  add("same", b.slice(0, start).join(""));
  diffMiddle(a.slice(start, endA), b.slice(start, endB), add);
  add("same", b.slice(endB).join(""));
  return pieces;
}

// Each word keeps the spaces after it. Line breaks stand alone, so a paragraph break isn't marked as changed
// just because the word before it was.
function words(text) {
  return text.match(/\n\s*|\S+[^\S\n]*|[^\S\n]+/g) ?? [];
}

// Spaces after a word don't count as a change.
function same(word, other) {
  return word === other || (word.trimEnd() !== "" && word.trimEnd() === other.trimEnd());
}

// Finds the longest run of words the drafts share, in order. Whatever isn't in it was cut or added.
function diffMiddle(a, b, add) {
  const width = b.length + 1;
  if ((a.length + 1) * width > MAX_CELLS) {
    // Too much to compare without freezing the page, so show it as one big change.
    add("cut", a.join(""));
    add("added", b.join(""));
    return;
  }

  // shared[i * width + j] is how many words a (from i on) and b (from j on) have in common.
  const shared = new Uint16Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      shared[i * width + j] =
        same(a[i], b[j])
          ? shared[(i + 1) * width + j + 1] + 1
          : Math.max(shared[(i + 1) * width + j], shared[i * width + j + 1]);
    }
  }

  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (same(a[i], b[j])) {
      add("same", b[j++]);
      i++;
    } else if (shared[(i + 1) * width + j] >= shared[i * width + j + 1]) {
      add("cut", a[i++]);
    } else {
      add("added", b[j++]);
    }
  }
  add("cut", a.slice(i).join(""));
  add("added", b.slice(j).join(""));
}
