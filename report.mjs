// Offsets are relative to the marked event, in source pixels, at requested sample times.
const round = n => Math.round(n * 100) / 100
export function buildReport(tracks, {axis, fps}) {
  const clips = tracks.map(({width,height,anchor,rect,points},i) => {
    const origin = rect[axis] + rect[axis === 'x' ? 'width' : 'height'] / 2
    const samples = points.map(p => ({
      ms: round((p.time-anchor)*1000),
      px: p.lost ? null : round(p[axis]-origin),
      x: p.lost ? null : round(p.x), y: p.lost ? null : round(p.y),
      score: round(p.score), lost: p.lost
    }))
    const tail = samples.filter(p => p.ms >= 0)
    let peak = null, step = null, settledMs = null
    for (const [j,p] of tail.entries()) {
      if (!j || p.lost) continue
      if (!peak || Math.abs(p.px) > Math.abs(peak.px)) peak = {ms:p.ms,px:p.px}
      const prev = tail[j-1]
      if (prev.lost) continue
      const delta = round(p.px-prev.px)
      if (!step || Math.abs(delta) > Math.abs(step.px)) step = {fromMs:prev.ms,ms:p.ms,px:delta}
    }
    // Earliest sample staying within 2 px of the last position through the end for ≥100 ms.
    const end = tail.at(-1)
    for (let j=tail.length-1;j>=0;j--) {
      const p=tail[j]
      if (p.lost || Math.abs(p.px-end.px)>2) break
      if (fps>10 && end.ms-p.ms>=99.99) settledMs=p.ms
    }
    return {id:i?'B':'A', width,height, anchorSec:anchor,rect,
      lost:samples.filter(s=>s.lost).length, peak,step,settledMs,samples}
  })
  let gap=null
  const warnings=[]
  if (fps<=10) warnings.push('Samples are at least 100 ms apart. Faster motion can be missed and settling time is unconfirmed.')
  for(const clip of clips) {
    if (clip.lost) warnings.push(clip.id+' lost '+clip.lost+' samples. Check the selection and inspect gaps before drawing conclusions.')
    if (!clip.peak) warnings.push(clip.id+' has no reliable samples after the event.')
  }
  if(clips.length===2) {
    const [a,b]=clips
    if (a.width!==b.width || a.height!==b.height) {
      warnings.push('Different frame sizes. Absolute pixel differences are not directly comparable. Use matched captures.')
    } else {
      const reference=new Map(b.samples.map(s=>[s.ms,s.px]))
      for(const s of a.samples){
        const other=reference.get(s.ms)
        if (s.ms<=0 || s.lost || other==null) continue
        const delta=round(s.px-other)
        if (!gap || Math.abs(delta)>Math.abs(gap.px)) gap={ms:s.ms,px:delta,a:s.px,b:other}
      }
      if(!gap) warnings.push('No shared valid sample after the event.')
    }
  }
  return {schema:'motion-lens/1', axis, fps, clips, gap, warnings}
}

export function markdown({axis,fps,clips,gap,warnings}, {before=0.6,after=1}={}) {
  const lines=[
    '# Motion Lens · investigate '+axis.toUpperCase()+' motion',
    '',
    'Inspect the interaction at the times below. Identify the relevant code, explain competing causes, and propose a minimal fix with a regression check.',
    'A is the current recording.'+(clips[1]?' B is a reference. Confirm whether its behavior is intended.':''),
    'Zero is the manually marked event. Source pixels, positive '+(axis==='x'?'right':'down')+', sampled at '+fps+' Hz. Times are approximate.',
    ''
  ]
  if(gap) lines.push('Largest aligned separation after the event at +'+gap.ms+' ms: A '+gap.a+' px, B '+gap.b+' px (A − B = '+gap.px+' px).','')
  const command=['node cli.mjs current.mp4']
  if(clips.length>1)command.push('reference.mp4')
  for (const c of clips) {
    const values=c.samples
    const selection=[c.anchorSec,c.rect.x,c.rect.y,c.rect.width,c.rect.height]
    command.push('--'+c.id.toLowerCase(),selection.join(','))
    lines.push('## '+c.id+' · '+c.width+'×'+c.height,
      'Anchor '+c.anchorSec.toFixed(4)+' s. Patch x,y,w,h: '+['x','y','width','height'].map(k=>round(c.rect[k])).join(', ')+'. Window '+values[0].ms+' to '+values.at(-1).ms+' ms.',
      'Peak signed excursion: '+(c.peak?c.peak.px+' px at +'+c.peak.ms+' ms':'unavailable')+'.',
      'Largest consecutive step: '+(c.step?c.step.px+' px from +'+c.step.fromMs+' to +'+c.step.ms+' ms':'unavailable')+'.',
      'Samples within 2 px of the last position for at least 100 ms through the end: '+(c.settledMs==null?'unconfirmed':'from +'+c.settledMs+' ms')+'.')
    const at = gap?.ms ?? c.step?.ms ?? c.peak?.ms
    if(at!=null){
      const p=values.findIndex(s=>s.ms===at)
      lines.push('Inspect the recording at '+(c.anchorSec+at/1000).toFixed(4)+' s.',
        'Nearby samples (ms → px): '+values.slice(Math.max(0,p-2),p+3).map(s=>s.ms+' → '+(s.px??'lost')).join(', ')+'.')
    }
    lines.push('')
  }
  command.push('--axis',axis,'--fps',fps,'--before',before,'--after',after)
  lines.push('## Reproduce locally','',
    'From the Motion Lens checkout, substitute the approved local recordings for the placeholder paths.',
    '```sh',command.join(' '),'```','',...warnings.map(w=>'Caution: '+w),
    'Check capture scale, gesture velocity and alignment first. A recording alone cannot prove input latency or a root cause. Inspect event handling, animation handoff and layout changes near the flagged time. Rerun the same gesture after the change and compare the trace.')
  return lines.join('\n')
}
