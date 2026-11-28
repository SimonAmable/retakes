---
name: retakes
description: Version every render of a video you make with the `retake` CLI (Retakes), and fix review notes people pin on frames. Use whenever you render a video in a project that has a .retakes/ folder, when someone says "save this version", "push it", "what did reviewers say", "fix the comments", "fork/remix that video", or hands you a Retakes link. Works with HyperFrames, Remotion and any other video project.
---

# Retakes: versions and frame feedback for agent-made video

`retake` keeps every version of a video: the source files, the render, and the prompt you were working from. People review on the web and pin comments to exact frames; you pull those comments back, already mapped to the scene file.

Check it's available with `retake --version`. If it isn't: `npm i -g retakes-cli` (or prefix every command with `npx retakes-cli`).

## Starting
- In a project without `.retakes/`: run `retake init` once. It detects HyperFrames or Remotion; anything else is versioned as a plain folder.
- Not logged in (`retake whoami` fails)? Ask the person to run `retake login`. Never ask for or type their token.

## After every render
Save a version as soon as a render finishes, before you show it or start the next change:

```
retake save -m "<what changed, short>" --prompt "<what the person asked for, in their words>"
```

- `-m` is the change ("tighter intro, music hard-cuts at 0:44"). `--prompt` is the request that led to it; quote the person closely. Both show on the web next to the video.
- `save` picks up the newest render in the engine's output folder. If you rendered somewhere else, add `--render path/to/file.mp4`.
- Saved source but rendered afterwards? `retake save --amend` attaches the render to the last unpushed version.
- Then `retake push`. It prints the page URL; give that link to the person.
- Projects are **private** unless someone chooses otherwise: only the owner can see them. Never run `retake push --public` (or `init --public`) unless the person asked to share or publish this video in this conversation. `retake push --private` hides it again.

Never edit or delete anything inside `.retakes/`.

## Before revising after a review
Always start with:

```
retake feedback
```

Each open note shows:
- the comment id (`c_…`) and version
- the timestamp, plus where it lives in the source (HyperFrames: `compositions/s08-features.html @ 1.39s`; Remotion: the frame number)
- the marked region (x/y as fractions of the frame) and a path to a still with that region boxed. **Open the still and look at it** before changing anything.

Fix every note you can, then render. Before saving, check that your change did what the notes asked and nothing else:

```
retake vdiff
```

It compares your new render with the last saved one, lists only the shots that changed, and makes images only for those. Open those images; don't re-watch the whole video. Then close the notes in the same save:

```
retake save -m "<what you fixed>" --prompt "<the notes you addressed>" --resolves c_abc,c_def
retake push
```

If a note is unclear or you disagree, don't resolve it; tell the person why.

Review incrementally: on the next round, `retake feedback` only lists notes that are still open, and `retake vdiff` only shows what changed since the last take.

## Related skills
- `retakes-watch`: understand any video (yours or a reference) as images: shots, bursts, beats.
- `retakes-recreate`: make a video in the style of a reference, with a direction round and cue-sheet approval.
- `retakes-match`: score your render against a reference, shot by shot, incrementally.

## Comparing and history
- `retake log` lists versions; `retake diff 3 4 --patch` shows source changes between two.
- `retake checkout 3` restores a version's source (save or discard current changes first). The next save branches from it.
- On the web, `<project URL>/compare?a=3&b=4` plays two versions in sync, side by side or as a wipe.

## Building on other videos
- `retake fork handle/project[@n] [dir]` copies a project to continue it.
- `retake remix handle/project[@n] [dir]` starts a new video in that one's style. It downloads the reference render and source into `reference/`, builds a watch pack of it, and writes `REMIX.md`. Then follow the `retakes-recreate` skill. Don't copy the reference's logos, footage or copy.
