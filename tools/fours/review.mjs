// Self-contained player. Open the generated review.html directly, even offline.
import {readFileSync, writeFileSync} from 'node:fs';
const dir=process.env.OUT||'tools/out/fours';
const data=file=>readFileSync(dir+'/'+file).toString('base64');
const cuts=JSON.parse(readFileSync(dir+'/cuts.json','utf8'));
const labels={face:'Face kick',stock:'Stock jab',pistol:'Pistol heel',sword:'Tachi plunge',claymore:'Claymore plunge',furrow:'Bayonet pin'};
const names=cuts.map(c=>labels[c.name]??c.name);
const thumbs=cuts.map((c,i)=>'<button class="shot" data-i="'+i+'"><span>0'+(i+1)+'</span>'+names[i]+'</button>').join('');
writeFileSync(dir+'/review.html',`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>All fours · First-person animation review</title>
<style>
*{box-sizing:border-box}
body{margin:0;color:var(--foreground,CanvasText);font:14px var(--font-sans,system-ui);color-scheme:light dark}
main{max-width:1100px;margin:auto}
button,select{cursor:pointer;font:inherit;background:var(--secondary,ButtonFace);border:1px solid var(--border,GrayText);border-radius:7px;color:inherit;min-height:34px;padding:5px 11px}
button:hover,select:hover{border-color:var(--foreground,currentColor)}
button[aria-pressed=true],#play{background:var(--foreground,CanvasText);color:var(--background,Canvas);border-color:transparent}
.film{display:grid;position:relative;overflow:hidden;border-radius:var(--radius,10px);cursor:pointer}
video{display:block;width:100%;aspect-ratio:16/9;object-fit:cover}
#start{position:absolute;left:16px;bottom:16px;border-radius:24px;min-height:44px;padding:0 22px;background:var(--background,Canvas);box-shadow:0px 2px 20px #0004;border:0;font-weight:600}
#name{font-size:13px;font-weight:600}
#counter,span{font:12px var(--font-mono,monospace);opacity:.72}
.row,.bar{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.row{margin:10px 0 2px;justify-content:space-between}
.bar{margin:4px 0 12px;font-size:13px}
#play{min-width:72px}
#loop{margin-left:auto}
nav{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}
.shot{display:flex;align-items:center;text-align:left;gap:10px;padding:8px 12px;font-weight:550;font-size:13px}
input{width:100%;accent-color:var(--foreground,CanvasText);cursor:pointer;margin:0;height:22px}
@media(max-width:595px){nav{grid-template-columns:repeat(2,1fr)}.shot{gap:6px;padding:6px;font-size:12px}.bar{gap:4px}.bar>*{padding:4px 7px}#loop{margin-left:0}#play{min-width:57px}}
</style></head><body><main>
<div class="film"><video preload="metadata" playsinline poster="data:image/jpeg;base64,${data('poster.jpg')}" src="data:video/mp4;base64,${data('compact.mp4')}"></video><button id="start">▶ &nbsp; Play all</button></div>
<div class="row"><strong id="name">All fours · Revision 3</strong><div id="counter">60 FPS</div></div>
<input type="range" min="0" max="${cuts.at(-1).start+cuts.at(-1).count-1}" value="0" aria-label="Scrub the reel" id="seek">
<div class="bar">
<button id="play">Play</button>
<button id="prev" aria-label="Previous frame">−1 f</button><button id="next" aria-label="Next frame">+1 f</button>
<button id="hit">Impact</button>
<select id="rate" aria-label="Playback speed"><option value="1">1×</option><option value=".5">½×</option><option value=".25">¼×</option></select>
<button id="loop" aria-pressed="false">Loop clip</button>
<button id="sound">Mute</button>
</div>
<nav aria-label="Play individual clips">${thumbs}</nav>
</main><script>
const cuts=${JSON.stringify(cuts)}, names=${JSON.stringify(names)};
const el=id=>document.getElementById(id), v=document.querySelector('video'), shots=[...document.querySelectorAll('.shot')];
let loop=false, active=0, started=false;
const frame=()=>Math.floor(v.currentTime*60+0.001);
function paint(f){
  active=cuts.findLastIndex(c=>c.start<=f);
  const c=cuts[active];
  el('name').textContent=names[active];
  el('counter').textContent='F '+String(f-c.start+1).padStart(3,'0')+' / '+c.count;
  el('seek').value=f;
  shots.forEach((s,i)=>s.setAttribute('aria-pressed',String(active===i)));
}
function go(f){
  f=Math.max(0,Math.min(+el('seek').max,f));
  started=true; el('start').hidden=true;
  v.currentTime=(f+.2)/60;paint(f);
}
function run(){
  if(!started||v.ended) go(0);
  v.play().catch(()=>{el('start').hidden=false});
}
function tick(){
  if(!v.paused){
    const c=cuts[active];
    if(loop&&frame()>=c.start+c.count) go(c.start);
    else paint(Math.min(frame(),+el('seek').max));
    requestAnimationFrame(tick)
  }
}
v.onplay=()=>{el('play').textContent='Pause';tick()};
v.onpause=()=>el('play').textContent='Play';
v.onended=()=>{if(loop){go(cuts[active].start);run()}};
el('play').onclick=document.querySelector('.film').onclick=()=>v.paused?run():v.pause();
el('rate').onchange=e=>v.playbackRate=+e.target.value;
el('loop').onclick=()=>{loop=!loop;el('loop').setAttribute('aria-pressed',String(loop))};
el('sound').onclick=()=>{v.muted=!v.muted;el('sound').textContent=v.muted?'Unmute':'Mute'};
el('seek').oninput=e=>{v.pause();go(+e.target.value)};
el('hit').onclick=()=>{v.pause();go(cuts[active].start+cuts[active].hit)};
el('prev').onclick=()=>{v.pause();go(frame()-1)};
el('next').onclick=()=>{v.pause();go(frame()+1)};
shots.forEach((s,i)=>s.onclick=()=>{go(cuts[i].start);run()});
</script></body></html>`);
