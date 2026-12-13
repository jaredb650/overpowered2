// node tools/fours/render.mjs [face stock pistol sword claymore furrow]
// Set FPS=60 for a sequence, ANGLE=1 for profile, WIDTH=1920 for full resolution.
// Use an in-memory bundle and local assets. No server or changes to the game.
import { chromium } from 'playwright-core';
import { rolldown } from 'rolldown';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const dir = resolve(process.env.OUT || 'tools/out/fours');
await mkdir(dir,{recursive:true});
const bundle = await rolldown({input:'tools/fours/stage.ts',transform:{define:{'import.meta.env.DEV':'false'}}});
const {output} = await bundle.generate({format:'iife',name:'Fours'});
await bundle.close();
const browser = await chromium.launch({channel:'chromium', args:['--use-angle=gl-egl','--enable-gpu','--ignore-gpu-blocklist','--use-gl=angle']});
try {
  const page=await browser.newPage();
  page.on('console',m=>console.log(m.text()));
  page.on('pageerror',e=>console.error(e));
  await page.route('https://stage.local/**',r=>{
    const file=new URL(r.request().url()).pathname;
    return file==='/' ? r.fulfill({body:'<!DOCTYPE html><body></body>',contentType:'text/html'}) :
      r.fulfill({path:resolve('public',file.slice(1))});
  });
  await page.goto('https://stage.local/');
  await page.addScriptTag({content:output[0].code});
  const times=await page.evaluate(async w=>{
    window.previewStage=await Fours.stage(w);
    return window.previewStage.timings;
  }, Number(process.env.WIDTH||800));
  await writeFile(dir+'/timings.json',JSON.stringify(times,null,2));
  const angle=Number(process.env.ANGLE||0);
  const fps=Number(process.env.FPS||0);
  for(const id of process.argv.length>2 ? process.argv.slice(2) : Object.keys(times)){
    if(process.env.CHECK) {
      console.log(await page.evaluate(id=>previewStage.audit(id),id));
      continue;
    }
    const {impact:h,duration:d}=times[id];
    const frames=fps ? Array.from({length:Math.ceil(fps*d)},(_,i)=>i/fps) :
      [0,h*.45,h*.73,h-.067,h-.033,h,h+.05,h+.12,h+.22,h+.32,h+.46,d-.016];
    const dest=dir+'/'+id+(angle?'_side':'')+(fps?'_seq':'');
    await mkdir(dest,{recursive:true});
    for(const [i,t] of frames.entries()){
      const data=await page.evaluate(([id,t,a,q])=>previewStage.frame(id,t,a,q),[id,t,angle,!!fps]);
      await writeFile(dest+'/'+String(i).padStart(4,'0')+'.jpg',Buffer.from(data,'base64'));
    }
    console.log('Rendered',id,frames.length);
  }
} finally {await browser.close()}
