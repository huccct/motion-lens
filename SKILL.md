---
name: motion-lens
description: Measure a moving UI detail in one or two local screen recordings. Use for drag-release jumps, bounce, settling, and motion regressions when investigating code or verifying a fix.
license: MIT
---

# Motion Lens

Use the checkout containing this file. Run Node.js 20+ with `ffmpeg` and `ffprobe` on PATH. Keep recordings local. Pass approved files directly to the CLI without extracting frames to disk, uploading footage, or committing captures.

## Measure

Mark the same event in each clip, such as the visible release of a slider. At that instant select a distinctive corner or icon that moves with the control. If the event or selection is unclear, use the Motion Lens viewer to mark it or get the coordinates from the user.

Run these examples from the checkout root. The first uses the bundled clips. Replace the paths and selections in the second with the actual measurements.

```sh
node ./cli.mjs demo/a.webm demo/b.webm --a 0.6,456,246,48,48
node ./cli.mjs "/path/current.mp4" "/path/reference.mp4" \
  --a 0.6,456,246,48,48 --b 0.9,450,246,48,48 --axis x --fps 60 --before 0.6 --after 1 --markdown
```

- Each selection is `seconds,x,y,width,height` in the displayed source video's pixels, measured from the top left. B defaults to A's selection. Omit the second file and `--b` for a single trace.
- Use `--axis y` for vertical movement. Choose 1–120 Hz and at most five seconds total. Higher sampling rates can repeat source frames.
- Default JSON includes samples and warnings. Use `--markdown` for a compact summary. Check lost samples and replay the flagged interval before relying on a peak or gap.

## Investigate and verify

Zero marks the selected event. Displacements are positive right or down. `gap` reports A minus B at their largest absolute post-event separation. Check scale, gesture speed and alignment. A peak measures travel from the anchor. Claim overshoot only when the intended endpoint is known.

Separate visible motion from possible causes. A recording alone cannot establish input latency. Trace event handling, animation handoff and layout around the flagged time. If a fix is requested, replay the same gesture at matching scale and speed, re-mark the event, rerun against the same reference and report the before/after measurements and remaining uncertainty.
