// ponytail: local translation only. Larger jumps need a coarse search first.
const radius = 40

// Keep the original patch fixed so a bad match cannot become the new target.
export function createTracker(frame, rect) {
  const { width, height } = frame
  function pixels(image) {
    if (image.width !== width || image.height !== height || image.data?.length !== width * height * 4) {
      throw new Error('Use RGBA frames of the same size throughout the clip.')
    }
    return image.data
  }

  const source = pixels(frame)
  let x = Math.round(rect.x)
  let y = Math.round(rect.y)
  const w = Math.round(rect.x + rect.width) - x
  const h = Math.round(rect.y + rect.height) - y
  if (!(x >= 0 && y >= 0 && w >= 5 && h >= 5 && x + w <= width && y + h <= height)) {
    throw new Error('Select a larger detail inside the frame (at least 5 × 5 pixels).')
  }
  const centerX = rect.x + rect.width / 2 - x
  const centerY = rect.y + rect.height / 2 - y
  let dx = 0, dy = 0

  // Bound the search cost even for large selections. Include the patch edges.
  const cols = Math.min(w, 19)
  const rows = Math.min(h, 19)
  const offsets = new Int32Array(cols * rows)
  const rgb = new Uint8Array(offsets.length * 3)
  const sums = [0, 0, 0]
  let energy = 0
  for (let i = 0; i < offsets.length; i++) {
    const u = Math.round((i % cols) * (w - 1) / (cols - 1))
    const v = Math.round(Math.floor(i / cols) * (h - 1) / (rows - 1))
    offsets[i] = (v * width + u) * 4
    for (let c = 0; c < 3; c++) {
      const value = source[(y * width + x) * 4 + offsets[i] + c]
      rgb[i * 3 + c] = value
      sums[c] += value
      energy += value * value
    }
  }
  for (const sum of sums) energy -= sum * sum / offsets.length
  if (energy < rgb.length * 16) {
    throw new Error('This patch is too uniform. Include a distinct corner or icon.')
  }

  return function step(image) {
    const data = pixels(image)
    const minX = Math.max(0, x - radius)
    const minY = Math.max(0, y - radius)
    const maxX = Math.min(width - w, x + radius)
    const maxY = Math.min(height - h, y + radius)
    let bestX = x, bestY = y, bestError = energy, bestCost = energy

    function consider(u, v) {
      const start = (v * width + u) * 4
      // Prefer nearby matches when several copies of an icon look alike.
      const bias = energy * 1e-6 * ((x - u) ** 2 + (y - v) ** 2)
      let error = 0
      for (let i = 0; i < offsets.length; i++) {
        const p = start + offsets[i]
        const r = rgb[i * 3] - data[p]
        const g = rgb[i * 3 + 1] - data[p + 1]
        const b = rgb[i * 3 + 2] - data[p + 2]
        error += r * r + g * g + b * b
        if (error + bias >= bestCost) return
      }
      bestCost = error + bias
      bestError = error
      bestX = u
      bestY = v
    }

    consider(x, y)
    if (bestError > 0) {
      for (let v = minY; v <= maxY; v++) {
        for (let u = minX; u <= maxX; u++) consider(u, v)
      }
    }
    const score = 1 - bestError / energy
    const lost = score < 0.4
    // Estimate fractional motion from the residual along the image gradient.
    function refine(stride) {
      let dot = 0, norm = 0
      const start = (y * width + x) * 4
      for (let i = 0; i < offsets.length; i++) {
        for (let c = 0; c < 3; c++) {
          const p = start + offsets[i] + c
          const slope = (data[p + stride] - data[p - stride]) / 2
          dot += (rgb[i * 3 + c] - data[p]) * slope
          norm += slope * slope
        }
      }
      return norm ? Math.max(-0.5, Math.min(0.5, dot / norm)) : 0
    }
    if (!lost) {
      x = bestX
      y = bestY
      dx = x > 0 && x + w < width ? refine(4) : 0
      dy = y > 0 && y + h < height ? refine(width * 4) : 0
    }
    return { x: x + centerX + dx, y: y + centerY + dy, score, lost }
  }
}
