import { openClip, analyze } from './video.mjs'

const fps = 60
const clamp = (n, max) => Math.max(0, Math.min(max, n))

export async function setup(current, { empty = false, files = [] } = {}) {
  const dialog = document.createElement('dialog')
  dialog.id = 'setup'
  dialog.setAttribute('aria-labelledby', 'setup-title')
  dialog.innerHTML = `
    <h2 id="setup-title">Set up recordings</h2>
    <p>Mark the same event and moving detail in each clip. Processing stays on this device.</p>
    <div id="setup-controls">
      <input hidden id="setup-file" type="file" accept="video/*,.mkv,.m4v" multiple>
      <div class="slots">
        <button data-slot="0"><b>A</b><span></span></button>
        <button data-slot="1"><b>B</b><span></span></button>
        <button id="setup-replace">Replace</button>
        <button id="setup-remove">Remove</button>
      </div>
      <button id="setup-pick">Choose or drop one or two recordings<small>MP4, MOV or WebM</small></button>
      <div id="setup-editor" hidden>
        <div id="setup-frame">
          <svg aria-hidden="true" preserveAspectRatio="xMidYMid meet"><rect vector-effect="non-scaling-stroke"/></svg>
        </div>
        <div class="timeline">
          <button id="setup-prev" aria-label="Previous sample">−1</button>
          <input id="setup-range" type="range" min="0" step="0.001" aria-label="Event time in seconds">
          <button id="setup-next" aria-label="Next sample">+1</button>
          <label>Event <input id="setup-time" type="number" min="0" step="any" required> s</label>
        </div>
        <p>Set the event time, then box a distinct corner or icon. Avoid straight edges. Click for a small box or enter source pixels.</p>
        <div class="coords">
          <label>X <input type="number" min="0" aria-label="Left edge"></label>
          <label>Y <input type="number" min="0" aria-label="Top edge"></label>
          <label>W <input type="number" min="1" aria-label="Selection width"></label>
          <label>H <input type="number" min="1" aria-label="Selection height"></label>
          <small id="setup-size"></small>
        </div>
      </div>
    </div>
    <div id="setup-message" role="status"></div>
    <progress hidden max="1" aria-label="Analysis progress"></progress>
    <div class="actions"><small>60 Hz · −0.6 to +1 s</small>
      <button id="setup-cancel">Cancel</button>
      <button id="setup-analyze" class="primary">Analyze</button>
    </div>`
  const get = id => dialog.querySelector('#setup-' + id)
  const slots = [...dialog.querySelectorAll('[data-slot]')]
  const inputs = [...dialog.querySelectorAll('.coords input')]
  const frame = get('frame'), svg = frame.querySelector('svg'), box = svg.querySelector('rect')
  const time = get('time'), range = get('range'), picker = get('file')
  const message = get('message'), progress = dialog.querySelector('progress')
  const tracks = []
  const controller = new AbortController()
  const { signal } = controller
  let index = 0, drag, resolve
  const result = new Promise(done => { resolve = done })
  const active = () => tracks[index]

  function finish(answer = null) {
    if (signal.aborted) return
    controller.abort()
    if (!answer) tracks.forEach(t => t.clip.destroy())
    dialog.close()
    dialog.remove()
    resolve(answer)
  }
  dialog.oncancel = dialog.onclose = get('cancel').onclick = () => finish()
  window.addEventListener('pagehide', () => finish(), { signal })

  function refresh() {
    slots.forEach((button, i) => {
      const t = tracks[i]
      button.disabled = i === 1 && !tracks[0]
      button.setAttribute('aria-pressed', String(i === index))
      button.lastElementChild.textContent = t ? (t.rect ? '✓ ' : '') + t.name : i ? 'Add reference' : 'Choose current'
    })
    get('analyze').disabled = get('controls').inert || !tracks.length || tracks.some(t => !t.rect || t.seeking)
  }
  function busy(state) {
    get('controls').inert = state
    refresh()
  }
  function mark(rect, updateInputs = true) {
    active().rect = rect
    box.style.display = rect ? '' : 'none'
    ;['x', 'y', 'width', 'height'].forEach((key, i) => {
      if (rect) box.setAttribute(key, rect[key])
      if (updateInputs) inputs[i].value = rect?.[key] ?? ''
    })
    message.textContent = rect && tracks.some(t => !t.rect) ? 'Select a detail in the other clip too.' : ''
    refresh()
  }
  function show(i) {
    index = i
    drag = null
    dialog.dataset.clip = i ? 'b' : 'a'
    const t = active()
    message.textContent = ''
    get('editor').hidden = get('replace').hidden = get('remove').hidden = !t
    get('pick').hidden = !!t
    frame.querySelector('video')?.remove()
    refresh()
    if (!t) return
    const { video, duration, width, height } = t.clip
    frame.prepend(video)
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`)
    get('size').textContent = `${width} × ${height}`
    range.max = time.max = Math.max(0, duration - 0.000001)
    range.value = time.value = t.anchor
    mark(t.rect)
  }

  async function load(entries, start) {
    if (!entries.length || get('controls').inert) return
    busy(true)
    message.textContent = 'Opening recordings…'
    let i = start
    const pending = []
    try {
      for (const entry of entries.slice(0, 2 - start)) {
        const { file, name, rect } = entry
        const clip = await openClip(file)
        if (signal.aborted) return clip.destroy()
        const anchor = entry.anchor ?? Math.min(0.6, clip.duration / 2)
        pending.push({ file, name: name || file.name || 'Recording', rect: rect ? { ...rect } : null, anchor, clip, fps })
        await clip.seek(anchor + 0.0005)
        if (signal.aborted) return
        i++
      }
      for (const old of tracks.splice(start, pending.length, ...pending)) old.clip.destroy()
      pending.length = 0
      show(start)
    } catch (error) {
      show(Math.min(start, Math.max(0, tracks.length - 1)))
      message.textContent = (i ? 'B · ' : 'A · ') + error.message
    } finally {
      pending.forEach(t => t.clip.destroy())
      busy(false)
    }
  }
  let target = 0
  function choose(i) {
    target = i
    picker.value = ''
    picker.click()
  }
  const upload = (list, i) => load(Array.from(list, file => ({ file })), list.length > 1 ? 0 : i)
  slots.forEach((button, i) => { button.onclick = () => tracks[i] ? show(i) : choose(i) })
  get('replace').onclick = get('pick').onclick = () => choose(index)
  picker.onchange = () => upload(picker.files, target)
  get('remove').onclick = () => {
    tracks.splice(index, 1)[0].clip.destroy()
    show(0)
  }
  dialog.ondragover = dialog.ondrop = event => {
    event.preventDefault()
    event.stopPropagation()
    if (event.type === 'drop') upload(event.dataTransfer.files, index)
  }

  async function seek(seconds, typed = false) {
    const t = active()
    const anchor = clamp(seconds, Number(time.max))
    if (!Number.isFinite(anchor)) return
    if (!typed) time.value = Number(anchor.toFixed(6))
    range.value = anchor
    if (t.anchor === anchor) return
    t.anchor = anchor
    t.seeking = true
    mark(null)
    try {
      if (await t.clip.seek(anchor + 0.0005)) t.seeking = false
    } catch (error) {
      if (active() === t) message.textContent = error.message
      t.seeking = false
    }
    refresh()
  }
  time.oninput = () => { if (time.validity.valid) seek(time.valueAsNumber, true) }
  time.onchange = () => { time.value = active().anchor }
  range.oninput = () => seek(range.valueAsNumber)
  get('prev').onclick = () => seek(active().anchor - 1 / fps)
  get('next').onclick = () => seek(active().anchor + 1 / fps)
  inputs.forEach(input => { input.oninput = () => {
    const [x, y, width, height] = inputs.map(field => field.valueAsNumber)
    const clip = active().clip
    const ok = x >= 0 && y >= 0 && width >= 1 && height >= 1 && x + width <= clip.width && y + height <= clip.height
    mark(ok ? { x, y, width, height } : null, false)
    if (!ok && inputs.every(field => field.value)) message.textContent = 'Keep the box inside the frame.'
  } })

  const point = e => new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse())
  frame.onpointerdown = e => {
    if (e.button || !e.isPrimary || active().seeking) return
    const { x, y } = point(e), { width, height } = active().clip
    if (x < 0 || x > width || y < 0 || y > height) return
    frame.setPointerCapture(e.pointerId)
    drag = { x: Math.round(x), y: Math.round(y), old: active().rect }
  }
  frame.onpointermove = frame.onpointerup = e => {
    if (!drag || !e.isPrimary) return
    const p = point(e), { width, height } = active().clip
    const x = clamp(Math.round(p.x), width), y = clamp(Math.round(p.y), height)
    const w = Math.abs(x - drag.x), h = Math.abs(y - drag.y)
    const size = Math.min(width, height, Math.max(24, Math.round(Math.max(width, height) / 20)))
    mark(w < 4 || h < 4
      ? { x: clamp(x - Math.floor(size / 2), width - size), y: clamp(y - Math.floor(size / 2), height - size), width: size, height: size }
      : { x: Math.min(x, drag.x), y: Math.min(y, drag.y), width: w, height: h })
    if (e.type === 'pointerup') drag = null
  }
  frame.onpointercancel = () => { if (drag) mark(drag.old); drag = null }

  get('analyze').onclick = async () => {
    busy(true)
    progress.hidden = false
    let i = 0
    try {
      for (const t of tracks) {
        const { anchor, clip, rect } = t
        message.textContent = `Tracking clip ${i ? 'B' : 'A'}…`
        t.points = await analyze(clip, rect, {
          anchor, fps, from: Math.max(0, anchor - 0.6), to: Math.min(clip.duration, anchor + 1), signal,
          onProgress: fraction => { progress.value = (i + fraction) / tracks.length },
        })
        i++
      }
      finish({ tracks, fps })
    } catch (error) {
      if (signal.aborted) return
      show(i)
      message.textContent = error.message
      progress.hidden = true
      busy(false)
    }
  }
  document.body.append(dialog)
  show(0)
  dialog.showModal()
  if (files.length) upload(files, 0)
  else if (!empty) load(current, 0)
  return result
}
