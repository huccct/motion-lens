# Motion Lens

**Show a coding agent exactly where an interaction goes wrong.** Compare two screen recordings, scrub through the motion, and copy a debugging brief with timestamps, pixel offsets and a command to reproduce the measurement.

[Try the demo](https://huccct.github.io/motion-lens/) · [中文说明](README.zh-CN.md) · [Agent skill](SKILL.md)

[![Motion Lens shows the same map gesture in two recordings. At 167 ms after release the current marker is 61.3 pixels farther right than the reference.](demo/preview.webp)](https://huccct.github.io/motion-lens/)

In the West Lake demo, both markers start and finish in the same place. A screenshot of either endpoint would miss the bug. Press **Event** and play at 0.25× to see one marker slide past the other and spring back.

> At +166.67 ms, A has moved 62.14 px right and B has moved 0.87 px right. The largest aligned gap is 61.27 px.

## Investigate a gesture

1. **Import clips** or drop in a recording of the current behavior (A) and an optional reference (B). Match the capture size, UI scale and gesture speed.
2. In each recording, mark the same visible event, such as release. Click a moving icon or drag a tight box around a distinctive corner. Choose **Analyze**.
3. Pick **X** or **Y** and scrub the curve. Click the largest gap to jump there. Check that the colored outline still follows the detail. Use **Align & track** to adjust it.
4. **Copy for AI** and paste the brief into your coding assistant alongside the component and expected behavior. After a change, record the same action and compare it against the same reference.

For example, add “In MapView, the pin should stay under the release point. Check how the drag handler hands off to the spring.” The brief supplies the observations and a local rerun command. **JSON** exports the full trace.

The browser processes recordings on your device. No uploads, analytics, model calls or API keys. Neither export includes footage or input filenames. Review the measurements before sharing.

## Run locally

The viewer is a static site with no build step. From the repository root, run `python3 -m http.server 8000 --bind 127.0.0.1` and open [localhost](http://127.0.0.1:8000/). Codec support depends on your browser. The bundled clips use VP9 WebM.

For the CLI, install Node.js 20+ and put `ffmpeg` and `ffprobe` on PATH. No npm install is needed.

```sh
node cli.mjs demo/a.webm demo/b.webm --a 0.6,456,246,48,48 --markdown
node cli.mjs current.mp4 reference.mp4 \
  --a 0.6,456,246,48,48 --b 0.9,450,246,48,48 --axis y > trace.json
node --test
```

Each selection is `seconds,x,y,width,height` in source pixels from the top left. B defaults to A's selection. Omit the second file for a single trace. The CLI accepts MP4, MOV, M4V, MKV and WebM. See `node cli.mjs --help` for sampling options and [SKILL.md](SKILL.md) for the agent workflow.

## Read the trace

Zero is the manually marked event. The browser samples from 0.6 s before to 1 s after at 60 Hz, clipped to the recording. Displacement is relative to each selection at zero, positive right or down. Summary magnitudes cover the period after zero. The brief and JSON preserve signs.

| Metric | Meaning |
| --- | --- |
| Largest gap | Greatest absolute difference between A and B at the same valid time. Requires equal frame sizes. |
| Peak travel | Farthest displacement from the starting position on the selected axis. |
| Largest step | Biggest change between adjacent valid samples. |
| Settled by | Earliest time from which every remaining sample stays within 2 px of the final position for at least 100 ms. |

**Limits.** The tracker looks for a fixed patch within 40 pixels per axis per step in an analysis frame scaled to a maximum long edge of 640 px. It estimates translation. Zoom, rotation, repeated details, straight edges, occlusion and fast jumps can fool it. Lost matches leave gaps. A 60 Hz sample rate can repeat captured frames. Browser seeking and FFmpeg decoding may differ slightly. Video alone cannot establish input latency or the cause of a bug.

The original demo uses synthetic motion. Its initial trace is precomputed with the CLI. Choose **Align & track → Analyze** to measure it again in the browser.

[MIT](LICENSE) © huccct
