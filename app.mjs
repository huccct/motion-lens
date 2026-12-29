import { openClip } from './video.mjs'
import { buildReport, markdown } from './report.mjs'
import { setup } from './setup.mjs'
import { paint } from './plot.mjs'
import { demoPoints } from './demo/trace.mjs'

const $=id=>document.getElementById(id)
const stage=$('stage'), scrub=$('scrub'), play=$('toggle')
let tracks=[], axis='x', report, first, last, frame, fps=60, raf=0, loadId=0, timer
const signed=n=>(n>0?'+':'')+n
const ms=n=>signed(Math.round(n))+' ms'
const px=n=>Math.abs(n).toFixed(1)+' px'
function notice(message){
  clearTimeout(timer)
  $('toast').textContent=message
  timer=setTimeout(()=>$('toast').textContent='',2900)
}
function warn(message){
  $('banner').hidden=!message
  $('banner').textContent=message
}

async function demo(){
  const id=++loadId
  const items=[]
  try {
    // Blob URLs keep seeking reliable even on static hosts without range requests.
    const files=window.embeddedClips ?? await Promise.all(['a','b'].map(async name=>{
      const response=await fetch('./demo/'+name+'.webm')
      if(!response.ok)throw new Error('Demo unavailable.')
      return response.blob()
    }))
    for(const [i,file] of files.entries()){
      const clip=await openClip(file)
      const points=demoPoints[i].map(([x,y,score],j)=>({x,y,score,lost:x===null,time:j/60}))
      items.push({file,clip,name:'West Lake '+(i?'B':'A')+'.webm',rect:{x:456,y:246,width:48,height:48},anchor:.6,fps:60,points})
      if(id!==loadId)return
    }
    mount(items,true)
  } catch(err){
    if(id===loadId){
      warn('The WebM demo could not open. Choose Import clips to analyze a local recording. '+err.message)
      if(!tracks.length)stage.textContent='Drop a recording here'
    }
  } finally {
    if(items!==tracks)items.forEach(t=>t.clip.destroy())
  }
}

function mount(next,isDemo){
  stop()
  warn('')
  for(const t of tracks)t.clip.destroy()
  tracks=next
  fps=tracks[0].fps
  stage.replaceChildren()
  stage.setAttribute('aria-busy','false')
  $('demo-label').hidden=!isDemo
  $('reset').hidden=isDemo
  for(const [i,t] of tracks.entries()){
    const {video,width,height}=t.clip
    t.width=width;t.height=height
    t.offset=Math.round((t.anchor-t.points[0].time)*fps)
    const panel=document.importNode($('panel').content.firstElementChild,true)
    const get=s=>panel.querySelector(s)
    get('.tag').textContent=i?'B':'A'
    get('h2').textContent=i?'Reference':'Current'
    get('.filename').textContent=t.name
    get('.filename').title=t.name+' · '+width+' × '+height
    t.output=get('output')
    t.view=get('.viewport')
    t.target=get('.target')
    t.ref=get('.reference')
    t.overlay=get('.overlay')
    video.setAttribute('aria-label',(i?'Reference':'Current')+' recording')
    t.view.prepend(video)
    stage.append(panel)
  }
  first=Math.min(...tracks.map(t=>-t.offset))
  last=Math.max(...tracks.map(t=>t.points.length-1-t.offset))
  scrub.min=first;scrub.max=last
  for(const node of document.querySelectorAll('.transport button, .selector button,#json,#brief,#speed,#scrub'))node.disabled=false
  changeAxis('x',true)
}

function changeAxis(next,jump=false){
  if(!tracks.length)return
  stop()
  axis=next
  for(const dir of ['x','y'])$(dir).setAttribute('aria-pressed',dir===axis)
  report=buildReport(tracks,{axis,fps})
  const {clips,gap,warnings}=report
  const highlight=gap || clips[0].peak
  $('headline').textContent=gap?'Largest gap':'Peak travel · A'
  $('peak').disabled=!highlight
  $('metric').textContent=highlight?px(highlight.px):'—'
  $('when').textContent=highlight?'at '+ms(highlight.ms):''
  $('peak').onclick=()=>seek(Math.round(highlight.ms*fps/1000))
  $('warnings').textContent=warnings.join(' ')
  $('warnings').hidden=!warnings.length
  const rows=document.querySelectorAll('tbody tr')
  for(const el of document.querySelectorAll('tr > :nth-child(3)'))el.hidden=clips.length<2
  clips.forEach((clip,i)=>{
    rows[0].cells[i+1].textContent=clip.peak?px(clip.peak.px):'—'
    rows[1].cells[i+1].textContent=clip.step?px(clip.step.px):'—'
    rows[2].cells[i+1].textContent=clip.settledMs==null?'—':Math.round(clip.settledMs)+' ms'
  })
  $('curve').setAttribute('aria-label',axis.toUpperCase()+' displacement from event in source pixels, by time. '+$('headline').textContent+' '+$('metric').textContent)
  render(jump?Math.round((highlight?.ms||0)*fps/1000):frame)
}

function drawGuides(t){
  const s=report.clips[tracks.indexOf(t)].samples[frame+t.offset]
  t.view.classList.toggle('missing',!s)
  t.output.textContent=s?(s.lost?'Lost':signed(+s.px.toFixed(1))+' px'):'—'
  t.overlay.hidden=!s||s.lost
  if(!s||s.lost)return
  const {clientWidth:w,clientHeight:h}=t.view
  const k=Math.min(w/t.width,h/t.height)
  function box(el,x,y){
    el.style.left=(w/2+(x-t.width/2)*k)+'px'
    el.style.top=(h/2+(y-t.height/2)*k)+'px'
    el.style.width=Math.max(8,t.rect.width*k)+'px'
    el.style.height=Math.max(8,t.rect.height*k)+'px'
  }
  box(t.ref,t.rect.x+t.rect.width/2,t.rect.y+t.rect.height/2)
  box(t.target,s.x,s.y)
}

function draw(){
  if(!report)return
  for(const t of tracks)drawGuides(t)
  paint($('curve'),report,first,last,frame)
}
async function render(n){
  if(!report)return
  frame=Math.max(first,Math.min(last,n))
  scrub.value=frame
  $('clock').textContent=ms(frame*1000/fps)
  scrub.setAttribute('aria-valuetext',$('clock').textContent)
  $('prev').disabled=frame===first
  $('next').disabled=frame===last
  try{
    const ready=await Promise.all(tracks.map(t=>{
      const p=t.points[frame+t.offset]
      return p?t.clip.seek(p.time+.0005):true
    }))
    if(ready.every(Boolean))draw()
  }catch(err){
    stop()
    warn(err.message)
  }
}
function stop(){
  cancelAnimationFrame(raf);raf=0
  play.querySelector('use').setAttribute('href','#play')
  play.setAttribute('aria-label','Play')
}
function seek(n){stop();render(n)}
function toggle(){
  if(raf)return stop()
  if(!report)return
  if(frame===last)render(first)
  const start=frame,origin=performance.now(),rate=Number($('speed').value)
  play.querySelector('use').setAttribute('href','#pause')
  play.setAttribute('aria-label','Pause')
  async function tick(now){
    const request=raf
    const n=Math.min(last,start+Math.floor(Math.max(0,now-origin)*rate*fps/1000))
    if(n!==frame)await render(n)
    if(raf!==request)return
    if(frame<last)raf=requestAnimationFrame(tick)
    else stop()
  }
  raf=requestAnimationFrame(tick)
}
$('speed').onchange=()=>{if(raf){stop();toggle()}}
$('prev').onclick=()=>seek(frame-1)
$('next').onclick=()=>seek(frame+1)
$('zeroBtn').onclick=()=>seek(0)
play.onclick=toggle
scrub.oninput=()=>seek(scrub.valueAsNumber)
$('x').onclick=()=>changeAxis('x')
$('y').onclick=()=>changeAxis('y')
$('overlays').onclick=()=>$('overlays').setAttribute('aria-pressed',!stage.classList.toggle('hide-guides'))
$('help').onclick=()=>{stop();$('guideBox').showModal()}
$('reset').onclick=demo
$('json').onclick=()=>{
  const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}))
  const a=document.createElement('a')
  a.href=url;a.download='motion-lens-'+axis+'.json'
  document.body.append(a);a.click();a.remove()
  setTimeout(()=>URL.revokeObjectURL(url),30000)
}
$('brief').onclick=async()=>{
  stop()
  const text=markdown(report)
  try{
    await navigator.clipboard.writeText(text)
    notice('Brief copied. Paste it into your coding assistant.')
  }catch{
    const field=$('manual').querySelector('textarea')
    field.value=text
    $('manual').showModal()
    field.select()
  }
}
async function configure(empty,files=[]){
  stop()
  const result=await setup(tracks,{empty,files})
  if(!result)return
  ++loadId
  mount(result.tracks,false)
}
$('import').onclick=()=>configure(true)
$('edit').onclick=()=>configure(false)
document.addEventListener('dragover',e=>e.preventDefault())
document.addEventListener('drop',e=>{
  e.preventDefault()
  if(!document.querySelector('dialog[open]')&&e.dataTransfer.files.length)configure(true,Array.from(e.dataTransfer.files))
})
document.addEventListener('keydown',e=>{
  if(!report||e.ctrlKey||e.altKey||e.metaKey||document.querySelector('dialog[open]')||
    e.target.matches('input,select,textarea')||(e.code==='Space'&&e.target.closest('button')))return
  const action={ArrowLeft:()=>seek(frame-1),ArrowRight:()=>seek(frame+1),Space:toggle,Digit0:()=>seek(0)}[e.code]
  if(action){e.preventDefault();action()}
})
document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()})
new ResizeObserver(draw).observe($('plot'))
new ResizeObserver(draw).observe(stage)
for(const node of document.querySelectorAll('.transport button, .selector button,#peak,#speed,#scrub'))node.disabled=true
demo()
