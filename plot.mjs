// The invisible native range above this canvas handles touch, pointer and keyboard input.
export function paint(canvas, report, first, last, frame) {
  const {clips, fps} = report
  const w = canvas.clientWidth, h = canvas.clientHeight
  if (!w || !h) return
  const dpr = Math.min(devicePixelRatio || 1, 3)
  const c = canvas.getContext('2d')
  if (canvas.width !== Math.round(w*dpr) || canvas.height !== Math.round(h*dpr)) {
    canvas.width=Math.round(w*dpr)
    canvas.height=Math.round(h*dpr)
  }
  c.setTransform(dpr,0,0,dpr,0,0)
  c.clearRect(0,0,w,h)
  const left=46, right=w-17, bottom=h-28, top=19
  const data=clips.flatMap(clip=>clip.samples.map(s=>s.px))
  const hi=Math.max(2,...data), lo=Math.min(-2,...data)
  const inc = Math.max(1,10**Math.floor(Math.log10((hi-lo)/3)))
  const step = [1,2,2.5,5,10].find(n=>n*inc>=(hi-lo)/4)*inc
  const max=Math.ceil(hi/step)*step, min=Math.floor(lo/step)*step
  const x=f=>left+(right-left)*(f-first)/(last-first)
  const y=n=>top+(bottom-top)*(max-n)/(max-min)
  function line(x1,y1,x2,y2,color){
    c.lineWidth=1;c.strokeStyle=color
    c.beginPath();c.moveTo(x1,y1);c.lineTo(x2,y2);c.stroke()
  }
  c.font='11px ui-monospace, Menlo, monospace'
  c.textAlign='right';c.textBaseline='middle'
  for(let n=min;n<=max;n+=step){
    c.fillStyle='#abb1ba'
    c.fillText(n,left-11,y(n))
    line(left,y(n),right,y(n),n===0?'#58606b':'#2b2e34')
  }
  const msPerTick=(last-first)*1000/fps/Math.max(2,(right-left)/64)
  const interval=[20,50,100,200,250,500,1000,2000].find(d=>d>=msPerTick) || 2000
  for(let ms=Math.ceil(first*1000/fps/interval)*interval;ms<=last*1000/fps;ms+=interval){
    const u=x(ms*fps/1000)
    if(ms===0) continue
    c.fillStyle='#9ba1ac';c.textAlign=u>right-24?'right':'center'
    c.fillText((ms>0?'+':'')+ms,u,bottom+17)
    line(u,top,u,bottom,'#ffffff09')
  }
  c.setLineDash([3,4])
  line(x(0),top-8,x(0),bottom+3,'#a6aab7')
  c.setLineDash([])
  c.textAlign=x(0)<left+26?'left':x(0)>right-26?'right':'center'
  c.fillStyle='#e0e3e8';c.fillText('0 ms',x(0),bottom+17)
  const theme=getComputedStyle(canvas)
  const colors=[theme.getPropertyValue('--a').trim(),theme.getPropertyValue('--b').trim()]
  clips.forEach(({samples},i)=>{
    c.beginPath()
    let start=true
    for(const s of samples){
      if(s.lost){start=true;continue}
      const u=x(s.ms*fps/1000)
      if(start)c.moveTo(u,y(s.px))
      else c.lineTo(u,y(s.px))
      start=false
    }
    c.setLineDash(i?[6,5]:[])
    c.lineWidth=2.3;c.lineJoin='round';c.lineCap='round';c.strokeStyle=colors[i];c.stroke()
  })
  c.setLineDash([])
  line(x(frame),top-10,x(frame),bottom+2,'#e9eaf0')
  c.fillStyle='#e9eaf0'
  c.beginPath();c.moveTo(x(frame)-4,top-12);c.lineTo(x(frame)+4,top-12);c.lineTo(x(frame),top-5);c.fill()
  clips.forEach(({samples},i)=>{
    const s=samples[frame-Math.round(samples[0].ms*fps/1000)]
    if(!s||s.lost)return
    c.beginPath();c.arc(x(frame),y(s.px),4.6,0,Math.PI*2)
    c.fillStyle=colors[i];c.fill();c.lineWidth=1.7;c.strokeStyle='#13161c';c.stroke()
  })
}
