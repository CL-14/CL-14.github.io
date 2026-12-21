# Antonio Cruel's website

My personal site: a departures board of things I've built. Plain HTML and CSS, with no framework, build step,
cookies or tracking.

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
| `wrangler.jsonc` | Cloudflare settings. Every push to `main` publishes the site. |
| `.assetsignore` | Files Cloudflare should not publish |

**Add a project:** copy an `<article class="project">`, give it a new `id`, put its image in `images/`, then add
a row to the departures board that links to that `id`.

**Add a section:** copy the `about` section, change its `id` and heading, and link it in the `<nav>`.

## Credits

Fonts: [Overpass](https://github.com/RedHatOfficial/Overpass), [Doto](https://github.com/oliverlalan/Doto) and
[DotGothic16](https://github.com/fontworks-fonts/DotGothic16) (only the letters だら), all under the SIL Open Font License (see `fonts/`).
