---
name: retakes-watch
description: Understand a video when you can only see images. Turns any video (a file, a URL, a Retakes project, your own render) into a watch pack — timeline strip, overview sheet, one strip per shot, every-frame bursts of transitions, shot list with cut types and palettes, tempo/beats/hits/loudness — with `retake watch`. Use whenever you need to know what happens in a video, how it's paced, how things move, or exactly when something occurs, before describing, recreating, reviewing or editing it.
---

# Watching video with `retake watch`

You read images well but you can't play a video. Sampling a few frames misses what matters most in motion work: cut timing, easing, overshoot, how text arrives, what lands on the beat. `retake watch` measures those locally (ffmpeg, no API keys) and lays them out as images and tables you can read precisely.

## Make the pack

```
retake watch <video>
```

`<video>` can be a file, `v3` (a saved version in this project), `handle/project[@n]` (a Retakes project), or a URL (needs `yt-dlp` installed). It prints the pack folder and reuses it if the video hasn't changed (`--force` rebuilds). Takes seconds.

## Read it cheapest-first (save tokens)

1. **`WATCH.md`** (text): length, size, fps, shot table (start, length, how each shot begins, motion level, palette), bursts list, holds, tempo, beats, hits, loudness.
2. **`timeline.png`** (one image): the whole video on one strip.
   - Green: how much the picture moves.
   - Blue: audio energy.
   - Grey ticks: beats. Orange ticks: hits.
   - Red lines: cuts. Amber: transitions.
   - Numbers: shot numbers.

   From this one image you can see the pacing, where the energy peaks, and whether cuts ride the music.
3. **`overview.jpg`** (one image): evenly spaced frames with timestamps. Story, look, typography at a glance.
4. **`scenes/sNN.jpg`**: open only the shots you're working on. Each strip runs left to right through one shot.
5. **`bursts/bNN.jpg`**: every frame through a transition or a fast move, timestamped. Read them to see:
   - easing: how far it moves per frame, where it slows;
   - overshoot or settle;
   - motion blur;
   - the exact frame something appears.

Stop reading once you can answer the question. Don't open every strip by default.

## Getting detail
- Small text, a logo, or a precise layout: pull a single full-resolution frame and look at it.
  ```
  ffmpeg -ss <seconds> -i <video> -frames:v 1 frame.png
  ```
- A span not covered by a burst: `retake watch` won't make it for you. Use ffmpeg with `select='between(t,a,b)'` and `tile`, or ask for `--bursts 16`.

## What the measurements mean
- **in**: `cut` is a one-frame switch. `transition (Nf)` is a gradual hand-off over N frames: a dissolve, wipe, morph or animated push. `fade through black/white` passes through a solid colour.
- **motion**: `still`, `low`, `medium` or `high`, the average change per frame inside the shot. A "still" shot can still contain a slow drift; check the strip.
- **holds**: stretches where the picture doesn't move (title holds, end cards). They matter for pacing.
- **cuts on beat**: how many cuts land within two frames of a beat. A high share means it was cut to music.
- **hits**: sharp sound onsets (impacts, whooshes, drum hits). SFX usually sit on these.

## What it can't tell you
- What the sound is (voice, words, genre, instruments) and what anyone says. There's a transcript only if openai-whisper is installed locally.
- If voice or music matters, say what you can infer from the beat and hit pattern, and ask the person for the script or the track.

## Write it down
Fill `cuesheet.md` in the pack. One row per shot, with the measured columns already done; add:
- what's on screen;
- any text;
- how things move;
- the sound.

That cue sheet is the contract for recreating or editing the video.
