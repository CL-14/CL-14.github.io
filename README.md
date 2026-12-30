# Antonio Cruel's website

My personal site: a departures board of things I've built, and a place to practise writing. The main pages are
plain HTML and CSS. There is no framework, build step or tracking, and no cookies for visitors.

## Work on it

```bash
python3 -m http.server 8000    # then open http://localhost:8000
```

| File | What's in it |
| --- | --- |
| `index.html` | The page in English |
| `es/index.html` | The page in Spanish. Change both when you edit one. |
| `style.css` | The look. Colours are at the top. |
| `404.html` | The "never showed up" page |
| `_headers` | Security headers, read by Cloudflare |
| `worker/` | Server code for the public posts (`/writing`) and the private editor (`/desk`) |
| `js/`, `writing.css` | The editor, and the look of the writing pages, including dark mode |
| `migrations/` | The structure of the database. The writing itself is never in this repo. |
| `test/` | Checks, above all that private posts stay private. Run with `node --test` (Node 22.13 or newer). |
| `wrangler.jsonc` | Cloudflare settings. Every push to `main` publishes the site. |
| `.assetsignore` | Files Cloudflare should not publish |

**Add a project:** copy an `<article class="project">`, give it a new `id`, put its image in `images/`, then add
a row to the departures board that links to that `id`.

**Add a section:** copy the `about` section, change its `id` and heading, and link it in the `<nav>`.

## The writing desk

Posts are written at `/desk`, and start private. Public ones appear at `/writing`, which the homepage doesn't link
to and search engines are asked to skip. Every saved change keeps the draft before it.

**Try it on your computer**, with a practice database:

```bash
echo "DEV_LOGIN=yes" > .dev.vars                  # skips the login, only on localhost
npx wrangler d1 migrations apply writing --local  # creates the practice database
npx wrangler dev                                  # then open http://localhost:8787/desk
```

**Set it up on Cloudflare**, once. Steps 1 and 2 come before merging to `main`, and step 3 after:

1. Create the database. Answer **no** if it offers to edit the settings file, then replace `PASTE-DATABASE-ID-HERE` in
   `wrangler.jsonc` with the `database_id` it prints, and create the tables:

   ```bash
   npx wrangler login
   npx wrangler d1 create writing
   npx wrangler d1 migrations apply writing --remote
   ```

2. Set up the login in the [Cloudflare dashboard](https://dash.cloudflare.com/), under **Zero Trust**. The first time,
   it asks for a team name and a plan (choose Free).
   - **Access controls > Policies > Add a policy:** action **Allow**, with one Include rule: **Emails**, your address.
   - **Access controls > Applications > Create new application**, with a **Public DNS** destination: domain
     `velvetlogic.dev`, path `desk` (this covers everything under it too). Not **Workers**, which would lock the whole
     site. Add the policy, and choose a login method: Cloudflare, or a one-time PIN by email.
   - From the application's **Additional settings**, copy the **Application Audience (AUD) Tag**.

3. Merge, wait for the site to publish, then store the settings that check each login. Until all three are there, the
   desk stays locked. Each command asks for its value:

   ```bash
   npx wrangler secret put ACCESS_TEAM   # only "name" from name.cloudflareaccess.com (Zero Trust > Settings)
   npx wrangler secret put ACCESS_AUD    # the AUD tag
   npx wrangler secret put OWNER_EMAIL   # the email address you log in with
   ```

Then open `/desk` in a private window. It should ask for a login.

**Link to it from the homepage:** add `<a href="/writing">Writing</a>` to the `<nav>` in both `index.html` files. To
let search engines in, remove the `X-Robots-Tag` line in `worker/index.js`.

## Credits

Fonts: [Overpass](https://github.com/RedHatOfficial/Overpass), [Doto](https://github.com/oliverlalan/Doto) and
[DotGothic16](https://github.com/fontworks-fonts/DotGothic16) (only the letters だら), all under the SIL Open Font License (see `fonts/`).
