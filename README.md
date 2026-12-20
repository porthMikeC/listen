# Listen (listen.dayaweb.org)

Free, no-login audiobooks of public-domain books. Static site on Cloudflare Pages,
audio on R2 (`audio.dayaweb.org`), anonymous counts from a small Worker.

**Status:** the site is built and works, with an empty library. No book loaded, nothing deployed.

## Folders

| Path | What |
|---|---|
| `site/` | The public site, deployed as-is to Pages. `books.json` is the library (empty for now). |
| `site/js/` | `app.js` pages and dock · `player.js` audio engine · `store.js` progress in localStorage · `offline.js` downloads · `sheet.js` Listen-in-your-app · `stats.js` events · `install.js` PWA install |
| `site/sw.js` | Service worker: offline shell, cached badges, offline audio with byte ranges |
| `schema/books.schema.json` | The shape of `books.json` |
| `tools/` | `serve.mjs` local server · `build-feeds.mjs` RSS + QR per book · `make-icons.mjs` · `make-sample.mjs` test book |
| `worker/` | Stats Worker + D1 schema (not deployed) |
| `dev/` | Throwaway sample book for testing. Never published, git-ignored. |

## Run locally

```
npm install
npm run dev          # the real (empty) site at http://localhost:8130
npm run dev:sample   # with a 6-chapter test book of tones at http://localhost:8131
npm run feeds        # rebuild site/feeds/ from site/books.json
npm run check        # validate site/books.json
```

## Player rules (from the brief)

- Started: played past 5 s. Finished: playback reaches the last 15 s by playing, and at least 80% of the chapter was actually heard. Skipping to the end does not count.
- "Mark as finished" / "Mark as unplayed" (long-press, right-click or the ⋯ button) are flagged manual and never count toward public numbers.
- Book completed: every chapter genuinely finished, sent once per book per device.
- A chapter with `"file": null` shows as "Coming soon" and is skipped by auto-advance.

## Still to do

1. **Loader** for *The New State* (needs ffmpeg): titles from the first line of each Markdown file, MP3 pairing report, re-encode to 64 kbps mono, ID3 tags and cover, ZIP, upload to R2, write `books.json`, build feed.
2. **Deploy:** Pages project for `site/`; R2 bucket with custom domain `audio.dayaweb.org` and a CORS rule allowing GET/HEAD with `Range` from `https://listen.dayaweb.org` (needed for offline downloads); D1 + Worker from `worker/`.
3. Test the podcast subscribe links on a real iPhone and Android phone.
4. Admin app behind Cloudflare Access.
