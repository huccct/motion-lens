#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import { statSync } from 'node:fs'
import { isAbsolute, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { createTracker } from './tracker.mjs'
import { buildReport, markdown } from './report.mjs'

const usage = `node cli.mjs a.mp4 [b.mp4] --a time,x,y,w,h [--b time,x,y,w,h]
  [--axis x|y] [--fps 60] [--before 0.6] [--after 1] [--markdown]
Use local MP4, M4V, MOV, WebM or MKV files. Times are seconds. Select a
distinct detail at the anchor using top-left pixels in the displayed video.
--b defaults to --a. Default axis is x. Choose 1–120 fps and up to 5 seconds
total. Output is JSON unless --markdown is set.`

const input = ['-v', 'error', '-protocol_whitelist', 'file', '-format_whitelist',
  'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm']
const batchBytes = 64 * 1024 * 1024

function run(tool, args) {
  const result = spawnSync(tool, [...input, ...args], {
    stdio: ['ignore', 'pipe', 'pipe'], timeout: 30000, maxBuffer: batchBytes + 65536,
  })
  if (result.error?.code === 'ENOENT') throw new Error(`Install FFmpeg and put ${tool} on PATH.`)
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`${tool} could not read this video. Try re-exporting as H.264 MP4.`)
  return result.stdout
}

function track(file, selection, fps, before, after) {
  if ((!isAbsolute(file) && /^[a-z][\w+.-]*:/i.test(file)) || !/\.(mp4|m4v|mov|webm|mkv)$/i.test(file)
      || !statSync(file, { throwIfNoEntry: false })?.isFile()) {
    throw new Error('Expected an existing local MP4, M4V, MOV, WebM or MKV file.')
  }
  const path = resolve(file)
  const fields = selection.split(',')
  if (fields.length !== 5 || fields.some(v => !v.trim() || !Number.isFinite(Number(v)))) {
    throw new Error('Use time,x,y,w,h, for example 0.6,456,246,48,48.')
  }
  const [anchor, x, y, w, h] = fields.map(Number)
  const { streams, format } = JSON.parse(run('ffprobe', [
    '-select_streams', 'V:0', '-show_entries', 'stream=width,height,duration:stream_side_data=rotation:format=duration',
    '-of', 'json', path,
  ]))
  const stream = streams?.[0]
  if (!stream?.width || !stream.height) throw new Error('No readable video track found.')
  const duration = Number(stream.duration ?? format?.duration)
  if (!(duration > 0 && Number.isFinite(duration))) throw new Error('Missing video duration. Re-export the recording first.')
  if (anchor < 0 || anchor >= duration) throw new Error(`Choose an anchor from 0 to just before ${duration} seconds.`)
  let { width, height } = stream
  const rotation = stream.side_data_list?.find(d => d.rotation != null)?.rotation || 0
  if (rotation % 90) throw new Error('Re-export the clip with its rotation baked in.')
  if (rotation % 180) [width, height] = [height, width]
  if (x < 0 || y < 0 || w <= 0 || h <= 0 || x + w > width || y + h > height) {
    throw new Error(`Keep the entire selection inside the ${width} × ${height} frame.`)
  }

  const scale = Math.min(1, 640 / Math.max(width, height))
  const sw = Math.max(1, Math.round(width * scale)), sh = Math.max(1, Math.round(height * scale))
  const sx = sw / width, sy = sh / height, bytes = sw * sh * 4
  const box = { x: x * sx, y: y * sy, width: w * sx, height: h * sy }
  const batch = Math.floor(batchBytes / bytes)
  const left = Math.floor(Math.min(before, anchor) * fps + 1e-8)
  const right = Math.min(Math.floor(after * fps + 1e-8), Math.max(0, Math.ceil((duration - anchor) * fps - 1e-8) - 1))
  if (!left && !right) throw new Error('The window has only one frame. Widen it or raise --fps.')
  const points = new Array(left + right + 1)
  points[left] = { time: anchor, x: x + w / 2, y: y + h / 2, score: 1, lost: false }

  // Decode bounded batches in chronological order. Traverse earlier ones backwards.
  for (const [dir, steps] of [[1, right], [-1, left]]) {
    if (!steps) continue
    let step
    for (let start = 0; start <= steps; start += batch) {
      const count = Math.min(batch, steps - start + 1)
      const first = Math.max(0, anchor + (dir > 0 ? start : 1 - start - count) / fps)
      const seek = Math.max(0, first - 0.25)
      // Use the last frame at or before each sample, allowing 0.5 ms for rounded WebM timestamps.
      const offsetSeconds = (first - seek + 0.0005).toFixed(9)
      const filter = `settb=AVTB,setpts=PTS-${offsetSeconds}/TB,fps=${fps}:start_time=0:round=up:eof_action=pass,scale=${sw}:${sh}`
      // Keep the preceding frame when a variable-rate capture holds it across the seek.
      const data = run('ffmpeg', ['-nostdin', '-ss', seek.toFixed(9), '-noaccurate_seek', '-i', path, '-map', '0:V:0',
        '-vf', filter, '-frames:v', String(count), '-pix_fmt', 'rgba', '-f', 'rawvideo', 'pipe:1'])
      if (data.length !== bytes * count) throw new Error('Video ended early. Shorten the window or re-export the clip.')
      for (let j = 0; j < count; j++) {
        const offset = (dir > 0 ? j : count - j - 1) * bytes
        const frame = { width: sw, height: sh, data: data.subarray(offset, offset + bytes) }
        const index = dir * (start + j)
        if (!index) {
          step = createTracker(frame, box)
          continue
        }
        const p = step(frame)
        points[left + index] = { time: Math.max(0, anchor + index / fps), x: p.x / sx, y: p.y / sy, score: p.score, lost: p.lost }
      }
    }
  }
  return { width, height, anchor, rect: { x, y, width: w, height: h }, points }
}

function main() {
  const string = { type: 'string' }
  const { values: opts, positionals: files } = parseArgs({ allowPositionals: true, options: {
    a: string, b: string, axis: string, fps: string, before: string, after: string,
    markdown: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
  } })
  if (opts.help) return console.log(usage)
  if (!opts.a || !files.length || files.length > 2 || (opts.b != null && files.length !== 2)) throw new Error(usage)
  const axis = opts.axis ?? 'x', fps = Number(opts.fps ?? 60)
  const before = Number(opts.before ?? 0.6), after = Number(opts.after ?? 1)
  if (!['x', 'y'].includes(axis)) throw new Error('--axis must be x or y.')
  if (!Number.isInteger(fps) || fps < 1 || fps > 120) throw new Error('--fps must be an integer from 1 to 120.')
  if (!(before >= 0 && after >= 0 && before + after > 0 && before + after <= 5)) {
    throw new Error('--before and --after must be nonnegative and total more than 0 and at most 5 seconds.')
  }
  const tracks = files.map((file, i) => {
    try { return track(file, i ? opts.b ?? opts.a : opts.a, fps, before, after) }
    catch (error) { throw new Error(`Clip ${i ? 'B' : 'A'}: ${error.message}`) }
  })
  const report = buildReport(tracks, { axis, fps })
  console.log(opts.markdown ? markdown(report, { before, after }) : JSON.stringify(report, null, 2))
}

try { main() }
catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
