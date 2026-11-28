---
name: retakes-recreate
description: Recreate a reference video at high quality: same pacing, cuts, motion and look, either as a close copy or in the same style with a new subject, brand and copy. Asks the person a short set of direction questions, studies the reference with `retake watch`, gets the cue sheet approved, builds, then checks against the reference with `retake match`, fixing only the shots that fail. Use when someone shares a video and says "make one like this", "remake", "recreate", "same style for my product", "remix", or runs `retake remix`.
---

# Recreating a reference video

The quality bar is the reference itself. Measure it, agree the plan with the person, build to the measurements, and check your render against it shot by shot. Use the `retakes-watch` and `retakes-match` skills along the way.

## 1. Ask for direction first (one round)
Ask everything in one go. Use your question tool if you have one (multiple choice, recommended option first); otherwise ask in one short message. Skip anything the person already told you.

1. **Goal:** a close copy of this video, the same style with a new subject, or loose inspiration?
2. **Keep:** which of these should match the reference?
   - pacing and cut timing
   - transitions and motion
   - typography
   - palette
   - music feel and beat sync
   - story structure
3. **Swap in:** their product or brand, copy, footage or screenshots, logo, colours.
4. **Format:** length, aspect ratio(s) and resolution. Default to the reference's.
5. **Sound:**
   - Voiceover: their script, or one you draft?
   - Music: they supply it, royalty-free, or none?
   - SFX: yes or no?
6. **Engine:** HyperFrames by default when available; Remotion or another if they use one.

Rights: never reuse someone else's logos, footage, music, voice or exact copy unless the person says they own it. Match the craft, not the assets.

## 2. Study the reference
```
retake watch <reference>
```
- Read `WATCH.md`, `timeline.png` and `overview.jpg`.
- Then read the scene strips and bursts for every shot you'll build.
- Fill the pack's `cuesheet.md`: on screen, text, motion notes, sound per shot.
- Note exact durations, transition lengths in frames, easing seen in the bursts, where cuts sit on beats, the palette hexes and the type style.

## 3. Get the cue sheet approved
Show the person the plan, written for their version:
- the cue sheet with their subject swapped in;
- the timings you'll hit;
- the audio plan;
- anything you can't match and why.

Wait for a yes or edits before building. This is the one checkpoint; after it, build without stopping.

## 4. Build to the measurements
- Set every shot's start and length from the cue sheet, to the frame.
- Copy transition lengths and easing from the bursts. For example, if the burst shows an element covering ~70% of its travel in the first 4 frames, that's a strong ease-out.
- Put cuts and hits where the reference has them relative to the beat. If you have different music, re-derive the beats from your track.
- Use the reference's palette roles (background, accent, text) with the person's colours swapped in, if they asked for their brand.

## 5. Render, save, compare
```
retake save -m "<what this take is>" --prompt "<the person's request>"
retake match <reference>
```
- `MATCH.md` scores each shot on layout, motion, color and timing, and lists the ones to look at, worst first, with side-by-side images (top: reference, bottom: yours).
- Fix those shots only, render, `retake save`, then `retake match` again. Shots that haven't changed since the last check are skipped and get no new images. That's what keeps each pass cheap.
- To confirm a fix touched only what you meant to, run `retake vdiff`. It shows only the shots that changed since the previous take.

When to stop:
- **Close copy:** overall ≥ 0.85, no shot under 0.7.
- **New subject in the same style:** timing and motion ≥ 0.8 per shot. Layout and colour can differ by design.
- **Or after 3 fix passes:** report what's still off and why.

## 6. Hand over
`retake push`, then give the person:
- the link;
- the match score;
- what deliberately differs from the reference;
- anything left to decide.
