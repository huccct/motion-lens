import assert from 'node:assert/strict'
import test from 'node:test'
import { createTracker } from './tracker.mjs'

function frame(x, y, noise = 0) {
  const width = 160, height = 96
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < data.length; i += 4) {
    const u = (i / 4) % width + 0.5 - x
    const v = Math.floor(i / 4 / width) + 0.5 - y
    const ink = Math.min(1, Math.max(0, 8 - Math.hypot(u, v)))
    const jitter = noise * Math.sin(i * 3.1)
    data[i] = 30 + ink * 190 + jitter
    data[i + 1] = 155 - ink * 95 + jitter
    data[i + 2] = 90 + jitter
    data[i + 3] = 255
  }
  return { data, width, height }
}

test('tracks a moving UI detail, holds on loss and recovers at the frame edge', () => {
  const rect = { x: 63, y: 33, width: 26, height: 26 }
  const blank = frame(-100, -100)
  assert.throws(() => createTracker(blank, rect), /uniform/)
  const step = createTracker(frame(76, 46), rect)
  let last
  for (const [x, y] of [[76, 46], [97, 28], [121.3, 35.75], [136.25, 53]]) {
    const result = step(frame(x, y, 4))
    assert.ok(!result.lost && result.score > 0.9)
    assert.ok(Math.hypot(result.x - x, result.y - y) < 0.2)
    last = result
  }
  const missing = step(blank)
  assert.ok(missing.lost && missing.score >= 0 && missing.score < 0.4)
  assert.deepEqual([missing.x, missing.y], [last.x, last.y])
  assert.deepEqual(step(frame(147, 83)), { x: 147, y: 83, lost: false, score: 1 })
  assert.equal(step(frame(122, 52)).x, 122)
})
