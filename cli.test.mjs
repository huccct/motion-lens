import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { buildReport, markdown } from './report.mjs'

test('CLI measures both demo clips relative to release', t => {
  for (const tool of ['ffmpeg', 'ffprobe']) {
    if (spawnSync(tool, ['-version']).error?.code === 'ENOENT') return t.skip(`${tool} unavailable`)
  }
  const run = (...args) => spawnSync(process.execPath,
    ['cli.mjs', 'demo/a.webm', 'demo/b.webm', '--a', '0.6,456,246,48,48', ...args],
    { cwd: new URL('.', import.meta.url), encoding: 'utf8' })
  const { status, stdout, stderr } = run()
  assert.equal(status, 0, stderr)
  assert.doesNotMatch(stdout, /\.webm/i)
  const { clips: [a, b], gap, warnings } = JSON.parse(stdout)
  assert.deepEqual(warnings, [])
  for (const [sample, px, ms] of [[a.peak, 62, 167], [b.peak, 9, 33], [gap, 61, 167]]) {
    assert.ok(Math.abs(sample.px - px) < 1.5, `Expected about ${px} px, got ${sample.px}`)
    assert.ok(Math.abs(sample.ms - ms) < 17, `Expected about ${ms} ms, got ${sample.ms}`)
  }
  const invalid = run('--fps', '0')
  assert.equal(invalid.status, 1)
  assert.equal(invalid.stdout, '')
  assert.match(invalid.stderr, /--fps/)
})

test('brief aligns different anchors, skips lost samples and omits private names', () => {
  const clip = (anchor, offsets) => ({
    name: 'private.mov', width: 960, height: 540, anchor,
    rect: { x: 0, y: 0, width: 40, height: 40 },
    points: offsets.map((offset, i) => ({
      time: anchor + i / 20, x: 20, y: 20 + offset, lost: offset === null, score: offset === null ? 0 : 1,
    })),
  })
  const a = clip(0.5, [0, null, -12, -11, -12])
  const b = clip(1, [0, 48, -3, -10, -12])
  const options = { axis: 'y', fps: 20 }
  const report = buildReport([a, b], options)
  assert.deepEqual(report.gap, { ms: 100, px: -9, a: -12, b: -3 })
  assert.equal(report.clips[0].step.px, 1)
  assert.equal(report.clips[0].settledMs, 100)
  const brief = markdown(report, { before: 0, after: 0.2 })
  assert.match(brief, /A lost 1 sample/)
  assert.match(brief, /--b 1,0,0,40,40 --axis y --fps 20 --before 0 --after 0.2/)
  assert.doesNotMatch(brief, /private/)
  b.width = 1920
  assert.equal(buildReport([a, b], options).gap, null)
})
