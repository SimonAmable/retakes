# Retakes

**Version control for agent-made video.** Every render your agent makes is saved with its source and the prompt behind it. Compare two cuts frame by frame, pin a comment on the exact spot that's wrong, and your agent pulls the fix list, already mapped to the scene file.

- **Engine-agnostic.** HyperFrames and Remotion get scene/frame mapping; any other folder (ffmpeg scripts, footage edits, other tools) gets versions, compare and comments.
- **Video understanding for image-only agents.** `retake watch` turns any video into a watch pack an agent can read: a timeline strip (motion, audio, beats, cuts), an overview sheet, one strip per shot, every-frame bursts of transitions, a shot list and a draft cue sheet. Local, no API keys.
- **Recreate references closely.** `retake match` scores your render against a reference shot by shot (timing, motion, colour, layout) and only makes images for shots that fail or changed since the last check, so each review pass stays cheap.
- **Built for agents.** Public skills teach Claude Code and Codex to save after each render, record the prompt, study references, recreate them, and start every revision from `retake feedback`.
- **Private by default.** Everything you push is visible only to you until you press **Make public** or run `retake push --public`.
- **Cheap to host.** One Cloudflare Worker, D1 and R2 (no fees when people watch). Files are content-addressed, so unchanged files and forks cost nothing.
- **Source available, free for personal use.** Use the hosted version or deploy your own copy in one click. Selling it or using it commercially needs a separate licence (see [License](#license)).

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/SimonAmable/retakes/tree/main/app)

## Quickstart

On the home page, press **Copy prompt** and paste it into your agent: it installs the CLI and the skills, signs you in and asks what to make. Or by hand:

```sh
npm i -g retakes-cli
retake skill install          # teaches Claude Code + Codex
retake login                  # opens the browser, approve the code
cd my-video
retake init                   # detects HyperFrames / Remotion / anything else
# …render…
retake save -m "first cut" --prompt "45s launch ad, green shader look"
retake push                   # prints the page URL (private: only you can see it)
retake push --public          # when you want to share it
```

## The review loop

1. On the project page press **Comment**, click the spot in the frame, write the note.
2. Your agent runs `retake feedback`:
   ```
   - [c_b04l50ojwj] v2 @ 0:17.48 — compositions/s08-features.html @ 1.39s (scene s08-features) — region x 0.34 y 0.30
     "The Automated tag lands a beat late here; pull it 4 frames earlier."
     — @studio, 2m ago · frame: .retakes/feedback/c_b04l50ojwj.jpg
   ```
   The `.jpg` is that frame with the region boxed.
3. It fixes, renders, then `retake save -m "…" --resolves c_b04l50ojwj && retake push`. The note closes.

## Watching and recreating video

Most agents read images well but can't play a video: a handful of sampled frames misses cut timing, easing, and what lands on the beat. Retakes measures those locally with ffmpeg and lays them out as images and tables.

```sh
retake watch reference.mp4        # or v3, handle/project@2, or a URL (with yt-dlp)
```

The watch pack:

| File | What it gives an agent |
| --- | --- |
| `WATCH.md` | Length, fps, shot table (start, length, cut or transition, motion level, palette), bursts, holds, tempo, beats, hits, loudness, reading order |
| `timeline.png` | The whole video as one strip: motion, audio energy, beats, hits, cuts, transitions, shot numbers |
| `overview.jpg` | Evenly spaced, timestamped frames: story and look at a glance |
| `scenes/sNN.jpg` | One strip per shot |
| `bursts/bNN.jpg` | Every frame through transitions and fast moves: easing, overshoot, exact timing |
| `cuesheet.md` | Draft cue sheet with the measured columns filled |

```sh
retake match reference.mp4        # your newest render vs the reference
retake vdiff                      # what changed between your last two takes
```

`match` pairs the reference's shots with yours, scores each, and writes `MATCH.md` with side-by-side images (reference on top, yours below) for the shots to fix, worst first. Re-run it after each fix: shots that haven't changed are reported as unchanged with no new images.

### Skills

`retake skill install` copies these into `~/.claude/skills` and `~/.codex/skills`:

| Skill | Use it for |
| --- | --- |
| [`retakes`](packages/cli/skills/retakes/SKILL.md) | Saving every render with its prompt, pushing, the review loop (`feedback` → fix → `vdiff` → `save --resolves`) |
| [`retakes-watch`](packages/cli/skills/retakes-watch/SKILL.md) | Understanding any video as images, cheapest-first |
| [`retakes-recreate`](packages/cli/skills/retakes-recreate/SKILL.md) | Remaking a reference: direction questions, cue sheet approval, build, match, fix |
| [`retakes-match`](packages/cli/skills/retakes-match/SKILL.md) | Scoring against a reference or a previous take, incrementally |

## Commands

| Command | What it does |
| --- | --- |
| `init [dir] [--engine e] [--public]` | Start versioning a folder |
| `save -m "…" [--prompt "…"] [--render f] [--resolves ids] [--amend]` | Snapshot source + newest render |
| `log` · `status` · `diff [a] [b] [--patch]` | History and changes |
| `checkout <n> [--render]` | Restore a version's source |
| `push [--public\|--private]` | Upload new versions (makes a 540p preview + poster locally with ffmpeg). Private by default |
| `feedback [--json] [--all]` | Open frame comments for your agent, with marked stills |
| `resolve <ids>` | Close comments by hand |
| `fork handle/slug[@n] [dir]` | Copy a project to build on |
| `remix handle/slug[@n] [dir]` | New project in another video's style (reference + source + watch pack + brief) |
| `watch <video>` | Watch pack for image-only agents |
| `match <reference> [yours]` | Shot-by-shot score against a reference, incremental |
| `vdiff [a] [b]` | Which shots changed between two takes |
| `skill install` · `skill list` · `skill agents-md` | Install the agent skills / list them / print an AGENTS.md block |

`RETAKES_REMOTE` and `RETAKES_TOKEN` override the server and token (CI, sandboxed agents).

## Plans (hosted)

| | Free | Pro | Self-hosted |
| --- | --- | --- | --- |
| Projects | Private by default, share any of them | Same | Same |
| Storage | 2 GB | 100 GB | Your R2 bucket |
| Full-quality renders | Newest 3 versions per project (+ starred) | All | All |
| Older versions | 540p preview + full source (re-renderable) | — | — |

Billing is stubbed (`/billing/checkout` returns 501). Set a user's plan in D1 until it's wired up.

## Self-hosting

Your own copy is one Cloudflare Worker with a D1 database and an R2 bucket. It fits in Cloudflare's free tier for personal use, and R2 doesn't charge for downloads.

1. Click **Deploy to Cloudflare** above. It copies this repo into your GitHub account, creates the Worker, database and bucket, and asks for one secret: `OWNER_PASSWORD`, the password you sign in with.
2. Open the `*.workers.dev` URL it gives you, pick your handle and enter that password.
3. Point the CLI at it: `retake login --remote https://your-worker.workers.dev`

No OAuth app to set up, and no plans or billing (`SELF_HOSTED` is `1`). Updates: pull new commits into your copy and push; Cloudflare redeploys and applies database migrations.

**Let other people in (optional).** Create a Google OAuth client (Google Cloud console → APIs & Services → Credentials → OAuth client ID → Web application) with redirect URI `https://your.domain/auth/google/callback`, then in the Worker's **Settings → Variables and secrets** add:

| Name | Type | Value |
| --- | --- | --- |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Secret | From the OAuth client |
| `ALLOWED_EMAILS` | Variable | Google emails that may join, comma-separated, or `*` for anyone |

On a self-hosted copy, Google accounts not on the list are turned away, so strangers can't fill your bucket.

**Publishing for others?** Set `OPERATOR_NAME`, `CONTACT_EMAIL` and `LEGAL_JURISDICTION` to show privacy and terms pages that name you.

**Without the button:**

```sh
cd app
npx wrangler d1 create retakes          # paste the database_id into wrangler.jsonc
npx wrangler r2 bucket create retakes-media
npx wrangler secret put OWNER_PASSWORD
npm run deploy
```

## Develop

```sh
npm install
npm run db:local
npm run dev                              # http://localhost:8787, with a dev login form
node packages/cli/bin/retake.js login --remote http://127.0.0.1:8787
npm test
```

See [AGENTS.md](AGENTS.md) for the layout and the rules.

## How storage works

- Each file is stored once by its SHA-256, in the uploader's namespace in R2. A version is a manifest of `path → hash` plus the render, poster and preview hashes.
- `push` asks the server which hashes it lacks and uploads only those; files over 90 MB go up in 50 MB parts.
- New projects, forks and remixes start private. Private projects, their pages and their files return 404 to everyone but the owner.
- A fork on the web is a new project whose first version points at the same objects: no copy. A CLI fork references the original render by hash, so it uploads nothing until something changes.
- On the free plan, renders beyond the newest three per project are deleted once nothing else uses them; their preview and source stay, so the video can be re-rendered.

## License

[PolyForm Noncommercial 1.0.0](LICENSE). You can clone, run, change and self-host Retakes for personal and other noncommercial use. Selling it, offering it as a paid service, or using it inside a business needs a commercial licence: email simonamable@gmail.com.
