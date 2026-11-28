---
name: retakes-match
description: Check a render against a reference video, or against your previous take, shot by shot and incrementally, with `retake match` and `retake vdiff`. Scores layout, motion, color and timing per shot and makes side-by-side images only for shots that fail or changed since the last check, so repeated reviews stay cheap. Use after rendering a recreation or remix, after fixing review notes, or whenever you need to know "how close is this" or "what did my change actually change".
---

# Checking your render: `retake match` and `retake vdiff`

Don't re-watch the whole video after every change. Both commands work out what's different and show you only that.

## Against a reference: `retake match <reference> [yours]`
`<reference>` and `[yours]` can each be:
- a file;
- `v3`;
- `handle/project[@n]`;
- a URL.

`[yours]` defaults to the newest render in this project.

The reference's shots are paired with yours, which handles added, dropped and split shots. Each pair is scored from 0 to 1:

| score | measures | if it's low |
| --- | --- | --- |
| **timing** | shot length vs the reference | Change the shot's start/duration. `Δlength` tells you by how much. |
| **motion** | how much it moves, and when within the shot | Wrong easing, wrong amount of travel, or movement starting late or early. Compare the bursts (`retake watch` on both). |
| **color** | palette distance | Background or accent colour is off, or the grading is too dark or light. |
| **layout** | where light and dark masses sit (composition) | Elements are in the wrong place or at the wrong scale. For a remix with new content this can be low and still fine. |

`MATCH.md` lists "Look at these first", worst first. Each entry has a pair image: the top row is the reference, the bottom row is yours, at the same relative moments.
- Open only those images.
- Fix the worst shots first, render, `retake save`, then run `retake match` again.
- Shots you didn't touch come back as **unchanged** with their previous score and no new image.

Also listed:
- **Missing**: shots in the reference that you don't have.
- **Extra**: shots you have that the reference doesn't.

## Between your own takes: `retake vdiff [a] [b]`
With no arguments it compares your newest render with the one before. Use it:
- after fixing review notes, to confirm you changed the right shots and nothing else;
- before pushing, to describe what changed.

Each shot is reported as:
- **changed**: the picture is different;
- **retimed**: the length changed;
- **shifted**: it only moved in time, because something earlier changed length;
- **added** or **removed**.

HyperFrames projects name the scene file. Images are made only for changed shots.

## Budget rules
- Read the text report first. Open an image only when the report says that shot needs it.
- Never open pair images for shots marked `ok`, `unchanged`, `same` or `shifted`.
- If a single shot keeps failing, `retake watch` the reference and read that shot's burst rather than more pair images.
