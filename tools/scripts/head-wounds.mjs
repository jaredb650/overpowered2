// node tools/shot.mjs --url '/?map=range' --w 1100 --h 760 --script tools/scripts/head-wounds.mjs --timeout 240 --out tools/out/head-wounds/view.png
// MOVIE=1 also saves a sequence for ffmpeg. Hold the pose so the camera can inspect the wound.
import {writeFileSync} from 'node:fs';
export default async function capture(page,h) {
  await page.waitForFunction(()=>window.__lab && window.__op2?.game.state==='playing',null,{timeout:90000});
  await page.evaluate(async()=>{
    const {ctx,game}=window.__op2, lab=window.__lab, r=ctx.render;
    const V=ctx.player.position.constructor;
    r.dynamicResolution.enabled=false;
    r.viewScene.visible=false;
    lab.settings.overlay=false;
    const canvas=document.querySelector('canvas#game');
    for(let el=canvas;el.parentElement;el=el.parentElement)
      for(const s of el.parentElement.children) if(s!==el) s.style.visibility='hidden';
    ctx.enemies.reset();
    const actors=['trooper','husk','gunner'].map((id,i)=>lab.spawner.place(id,new V(i*2,0,2),'off'));
    for(const e of actors) for(const p of e.plates) if(p.spec.regions.includes("head")) {p.mesh.visible=false;p.hp=0;}
    for(let i=0;i<15;i++) await new Promise(requestAnimationFrame);
    for(const e of actors) e.char.shedHeadgear([]);
    game.frame=()=>{};
    window.pose=(i,a,fire,dt)=>{
      ctx.time.elapsed+=dt;
      const e=actors[i], c=e.char, b=c.bones[4];
      c.root.updateMatrixWorld(true);
      const local=(x,y,z)=>new V(x,y,z).applyMatrix4(b.matrixWorld);
      const center=local(0,.09,.025);
      if(fire){
        const [x,y,side,source]=[[.041,.119,.22,'harrow'],[-.04,.068,-.65,'awl'],[.028,.147,.65,'furrow']][i];
        const aim=local(x,y,.052), origin=local(side,y,1), dir=aim.clone().sub(origin).normalize();
        const hit=ctx.gore.raycastCharacter(c,origin,dir,2,true);
        if(hit?.region!=='head') throw Error('Expected head, got '+hit?.region);
        ctx.gore.wound(c,{source,type:'bullet',amount:75,bone:hit.bone,region:hit.region,point:hit.point.clone(),dir,force:0,surface:hit.surface},1);
      }
      const cam=r.camera;
      cam.position.copy(local(.66*Math.sin(a),.16,.025+.66*Math.cos(a)));
      cam.fov=34;cam.updateProjectionMatrix();cam.lookAt(center);cam.updateMatrixWorld();
      r.render();
      return canvas.toDataURL('image/jpeg',.96).split(',')[1];
    };
  });
  let n=0;
  for(const [i,name] of ['trooper','husk','gunner'].entries()){
    const frame=async(a,fire=false)=>{
      const jpg=await page.evaluate(args=>window.pose(...args),[i,a,fire,1/30]);
      if(process.env.MOVIE) writeFileSync(h.outDir+'/'+String(n++).padStart(4,'0')+'.jpg',Buffer.from(jpg,'base64'));
    };
    const side=i===1?-1:1;
    await frame(0);
    await h.shot(name+'-before');
    if(process.env.MOVIE) for(let j=1;j<16;j++) await frame(side*j*.012);
    await frame(side*.2,true);
    // The hit frame now shows the initial puncture. Let the opening finish for the still.
    if(!process.env.MOVIE) await page.evaluate(args=>window.pose(...args),[i,side*.2,false,.1]);
    await h.shot(name);
    if(process.env.MOVIE) for(let j=1;j<=96;j++) await frame(side*(.2+3.1*(1-Math.cos(Math.PI*j/96))/2));
    await frame(side*3.3);
    await h.shot(name+'-back');
  }
}
