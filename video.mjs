import { createTracker } from './tracker.mjs';

function waitFor(video, event, start, signal) {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const ready = () => { if (!video.seeking) finish(); };
    const failed = () => finish(new Error('Cannot decode this clip. Try an H.264 MP4 or VP9 WebM.'));
    const aborted = () => finish(signal.reason);
    const timer = setTimeout(() => finish(new Error('Video decoding timed out.')), 15000);
    function finish(error) {
      clearTimeout(timer);
      video.removeEventListener(event, ready);
      video.removeEventListener('error', failed);
      signal?.removeEventListener('abort', aborted);
      if (error) reject(error);
      else resolve(true);
    }
    video.addEventListener(event, ready);
    video.addEventListener('error', failed);
    signal?.addEventListener('abort', aborted);
    try { start(); } catch (error) { finish(error); }
  });
}

async function seekFrame(video, time, signal) {
  signal?.throwIfAborted();
  if (!Number.isFinite(time)) throw new RangeError('Invalid seek time.');
  const target = Math.max(0, Math.min(time, video.duration - 0.000001));
  if (!video.seeking && video.readyState >= 2 && Math.abs(video.currentTime - target) < 0.000001) return true;
  return waitFor(video, 'seeked', () => { video.currentTime = target; }, signal);
}

function release(video) {
  video.pause();
  video.removeAttribute('src');
  video.load();
}

async function loadVideo(url, signal) {
  const video = document.createElement('video');
  video.muted = video.playsInline = true;
  video.preload = 'auto';
  try {
    await waitFor(video, 'loadeddata', () => { video.src = url; }, signal);
    // Some MediaRecorder WebMs only expose a finite duration after an end seek.
    if (video.duration === Infinity) {
      await seekFrame(video, 1e10, signal);
      await seekFrame(video, 0, signal);
    }
    if (!video.videoWidth || !video.videoHeight || !(video.duration > 0 && Number.isFinite(video.duration))) {
      throw new Error('This file has no readable video track or duration.');
    }
    return video;
  } catch (error) {
    release(video);
    throw error;
  }
}

export async function openClip(file) {
  const url = URL.createObjectURL(file);
  let video, pending;
  try { video = await loadVideo(url); }
  catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
  return {
    video, width: video.videoWidth, height: video.videoHeight, duration: video.duration,
    async seek(seconds) {
      if (!video.src) return false;
      pending?.abort();
      const request = pending = new AbortController();
      try { return await seekFrame(video, seconds, request.signal); }
      catch (error) {
        if (request.signal.aborted) return false;
        throw error;
      }
    },
    destroy() {
      pending?.abort();
      release(video);
      URL.revokeObjectURL(url);
    },
  };
}

export async function analyze(clip, rect, {
  from = 0, to = clip.duration, anchor = from, fps = 30, signal, onProgress,
} = {}) {
  const { width, height } = clip;
  const { x, y, width: w, height: h } = rect;
  if (![from, to, anchor, fps, x, y, w, h].every(Number.isFinite)
      || from < 0 || from > anchor || anchor > to || anchor >= clip.duration || to > clip.duration + 1e-6 || fps <= 0
      || x < 0 || y < 0 || w <= 0 || h <= 0 || x + w > width + 1e-6 || y + h > height + 1e-6) {
    throw new RangeError('Check the selection and time range.');
  }
  if (!clip.video.src) throw new DOMException('Clip closed', 'AbortError');
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 640 / Math.max(width, height));
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const sx = canvas.width / width, sy = canvas.height / height;
  const box = { x: x * sx, y: y * sy, width: w * sx, height: h * sy };
  const ctx = canvas.getContext('2d', { willReadFrequently: true, alpha: false });
  // Only whole intervals from the anchor. The clip duration is an exclusive bound.
  const before = Math.floor((anchor - from) * fps + 1e-8);
  const after = Math.min(Math.floor((to - anchor) * fps + 1e-8),
    Math.max(0, Math.ceil((clip.duration - anchor) * fps - 1e-8) - 1));
  if (!before && !after) throw new RangeError('Widen the time range or increase the sample rate.');
  const points = new Array(before + after + 1);
  points[before] = { time: anchor, x: x + w / 2, y: y + h / 2, score: 1, lost: false };
  let done = 0;
  onProgress?.(0);
  // A separate decoder keeps the visible player and selection at the user's frame.
  const video = await loadVideo(clip.video.src, signal);
  async function frameAt(time) {
    // Match the CLI's half-millisecond allowance for rounded WebM timestamps.
    await seekFrame(video, time + 0.0005, signal);
    signal?.throwIfAborted();
    if (!clip.video.src) throw new DOMException('Clip closed', 'AbortError');
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return ctx.getImageData(0, 0, canvas.width, canvas.height);
  }
  try {
    const initial = await frameAt(anchor);
    onProgress?.(++done / points.length);
    for (const [direction, steps] of [[1, after], [-1, before]]) {
      if (!steps) continue;
      const step = createTracker(initial, box);
      for (let i = 1; i <= steps; i++) {
        const time = Math.max(0, anchor + direction * i / fps);
        const point = step(await frameAt(time));
        points[before + direction * i] = { ...point, time, x: point.x / sx, y: point.y / sy };
        onProgress?.(++done / points.length);
      }
    }
    return points;
  } finally {
    release(video);
  }
}
