# retakes-cli

**Version control for agent-made video.** The `retake` CLI saves every render your AI agent makes, with its source files and the prompt behind it, and pushes it to [Retakes](https://retakes.simonamable.workers.dev), where you compare cuts and pin comments to frames. Your agent then pulls those comments back as a fix list.

Works with HyperFrames, Remotion and any other video folder. Needs Node 20+ and ffmpeg. Runs on macOS, Linux and Windows.

## Quickstart

The fast way: on [the Retakes home page](https://retakes.simonamable.workers.dev) press **Copy prompt** and paste it into Claude Code, Codex, Cursor or any agent. Or by hand:

```sh
npm i -g retakes-cli
retake skill install          # teaches Claude Code and Codex to use it
retake login                  # opens the browser; approve the code
cd my-video
retake init                   # detects HyperFrames, Remotion or anything else
# …render…
retake save -m "first cut" --prompt "45s launch ad, green shader look"
retake push                   # prints the link (private: only you can see it)
```

## Commands

| Command | What it does |
| --- | --- |
| `init [dir] [--engine e] [--public]` | Start versioning a folder |
| `save -m "…" [--prompt "…"] [--render f] [--amend]` | Snapshot the source and the newest render |
| `log` · `status` · `diff [a] [b] [--patch]` | History and changes |
| `checkout <n> [--render]` | Put a version's source back |
| `push [--public\|--private]` | Upload new versions, with a 540p preview and poster made locally |
| `feedback [--json] [--all]` | Open frame comments for your agent, with marked stills |
| `resolve <ids>` | Close comments by hand |
| `fork handle/slug[@n] [dir]` | Copy a public project to build on |
| `remix handle/slug[@n] [dir]` | New project in another video's style |
| `watch <video>` | Turn any video into images and notes an image-only agent can read |
| `match <reference> [yours]` | Shot-by-shot score against a reference |
| `vdiff [a] [b]` | Which shots changed between two takes |
| `skill install` · `skill list` · `skill agents-md` | Install the agent skills, list them, or print an AGENTS.md block |

`RETAKES_REMOTE` and `RETAKES_TOKEN` override the server and the token (CI, sandboxed agents). `retake login --remote https://your.domain` points the CLI at a self-hosted server.

## Links

- Docs: https://retakes.simonamable.workers.dev/docs (also [as Markdown](https://retakes.simonamable.workers.dev/docs.md))
- Source and self-hosting: https://github.com/SimonAmable/retakes

## License

[PolyForm Noncommercial 1.0.0](https://polyformproject.org/licenses/noncommercial/1.0.0): free for personal and other noncommercial use. Commercial use needs a separate licence; see the repository.
