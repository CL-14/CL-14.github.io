-- The tables behind the writing desk. Run once with "wrangler d1 migrations apply" (see README).
-- Only the empty structure lives in this file. The writing itself is never stored in the repo.

CREATE TABLE posts (
  id           INTEGER PRIMARY KEY,
  slug         TEXT UNIQUE,            -- the public address, empty while the post is private
  title        TEXT NOT NULL,
  body         TEXT NOT NULL,          -- Markdown
  tag          TEXT NOT NULL CHECK (tag IN ('daily life', 'interesting things', 'books')),
  visibility   TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'public')),
  created_at   TEXT NOT NULL,          -- all dates are ISO text in UTC
  updated_at   TEXT NOT NULL,
  published_at TEXT                    -- first time it went public
);

-- Every time a save changes the text, the text it replaces is copied here.
CREATE TABLE versions (
  id       INTEGER PRIMARY KEY,
  post_id  INTEGER NOT NULL REFERENCES posts (id) ON DELETE CASCADE, -- deleting a post deletes its drafts
  title    TEXT NOT NULL,
  body     TEXT NOT NULL,
  saved_at TEXT NOT NULL               -- when this older text was written
);

CREATE INDEX versions_by_post ON versions (post_id);
