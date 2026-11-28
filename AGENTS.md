# Working on Retakes

Retakes is version control for agent-made video. Two parts:

- `packages/cli/`: the `retake` CLI, plain Node ESM with **no dependencies** (Node 20+, Windows/macOS/Linux). Keep it that way: it must install in seconds inside any agent sandbox.
  - `src/store.js`: the local store in `.retakes/` (content-addressed objects, one JSON file per version).
  - `src/snapshot.js`: scanning and hashing with a cache; ignore rules in `src/ignore.js`.
  - `src/adapters/`: one file per video engine (`detect`, `ignore`, `renderDirs`, `timeline`, `locate`). Adding an engine means adding one file and registering it in `adapters/index.js`.
  - `src/commands/`: `local.js` (init/save/log/status/diff/checkout), `remote.js` (login/push/feedback/fork/remix), `video.js` (watch/match/vdiff), `skill.js`.
  - `src/video/`: local video analysis. `frames.js` (64×36 gray + 16×9 colour frames, cached by hash), `analyze.js` (motion, cuts, transitions, palettes), `audio.js` (FFT onsets, tempo, beats, hits, loudness), `sheets.js` (one-pass frame extraction, tiling, timeline image), `pack.js` (watch packs), `match.js` (shot alignment, scores, incremental state).
  - `skills/`: the public skills (`retakes`, `retakes-watch`, `retakes-recreate`, `retakes-match`). Keep them in step with the commands; `retake skill install` copies every folder here.
  - Analysis must stay local (ffmpeg + Node), with no API keys. Images are only made for what an agent needs to look at: that is the token budget.
- `app/`: one Cloudflare Worker (Hono) with D1 for metadata and R2 for files.
  - `migrations/`: D1 schema. Add a new numbered file; never edit an applied one.
  - `src/routes/api.ts`: JSON API for the CLI and the web client. `src/routes/pages.ts`: server-rendered pages. `src/routes/auth.ts`: GitHub OAuth, dev login, logout.
  - `src/lib/data.ts`: project/version queries, hash resolution, render pruning, forks.
  - `public/static/`: `app.css` and `app.js` (no build step).

## Rules
- Brand strings live in `packages/cli/src/brand.js` and the `BRAND_NAME` var in `app/wrangler.jsonc`.
- Objects are stored under the uploader's namespace (`b/<userId>/<sha256>`). A version may only reference hashes that `resolveHashes` finds: the pusher's own, the project's, or the forked-from version's.
- Projects are private by default (CLI `init`, `POST /api/projects`, web forks). Only an explicit `--public` / Make public shares one. Private projects must 404 for everyone except the owner (`readable()` in `lib/data.ts`).
- UI: icons come from `icon()` in `views/layout.ts`; the get-started prompt from `installPrompt()`, so the home page, the modal and the docs say the same thing.
- Use the `html` tagged template for every page; it escapes by default. Use `raw()` only for markup you wrote.

## Run it
```
npm install
cp app/.dev.vars.example app/.dev.vars
npm run db:local
npm run dev                       # http://localhost:8787, dev login enabled
node packages/cli/bin/retake.js login --remote http://127.0.0.1:8787
npm test                          # CLI unit tests
npm run typecheck                 # Worker types
```
