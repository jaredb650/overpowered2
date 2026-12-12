// Same shot.mjs options as head-wounds.mjs. Use a separate output directory for this sequence.
// FACE_CASE=eye, jaw or crown follows the face during a live ragdoll handoff.
// BLEED=1 follows dynamic wounds for another four seconds after the close-up.
import {writeFileSync} from 'node:fs';
export default async function live(page,h) {
  await page.waitForFunction(()=>window.__lab && window.__op2?.game.state==='playing',null,{timeout:90000});
  const bleed=process.env.BLEED==='1';
  await page.evaluate(async ({feature,bleed,reverse})=>{
    const {ctx}=window.__op2, lab=window.__lab, r=ctx.render;
    const {HELMET}=await import('/src/enemies/wounds/armour.ts');
    const V=ctx.player.position.constructor;
    r.dynamicResolution.enabled=false;
    r.viewScene.visible=false;
    lab.settings.overlay=false;
    ctx.enemies.reset();
    const canvas=document.querySelector('canvas#game');
    const e=lab.spawner.place('trooper',new V(0,0,2),'off');
    if(!e.plates.length) ctx.enemies.fitPlates(e,[HELMET]);
    const b=e.char.bones[4];
    const local=(x,y,z)=>new V(x,y,z).applyMatrix4(b.matrixWorld);
    let start,front,right;
    window.take=async n=>{
      lab.step(n===0?18:n<132?1:2);
      while(lab.steps>0) await new Promise(requestAnimationFrame);
      b.updateWorldMatrix(true,false);
      if(bleed && n===0) {
        front=new V().setFromMatrixColumn(b.matrixWorld,2).setY(0).normalize();
        right=new V(front.z,0,-front.x);
      }
      let result;
      if(n===24){
        start=ctx.time.elapsed;
        const f=e.char.faceFit;
        const target=feature==='eye'?[f.eyeX,f.eyeY]:feature==='jaw'?[0,f.mouthY-.017]:
          feature==='crown'?[.012,f.eyeY+.068]:null;
        const o=target?local(...target,2):local(.2,.12,2);
        const dir=(target?local(...target,0):local(.04,.12,.06)).sub(o).normalize();
        const hit=ctx.gore.raycastCharacter(e.char,o,dir,4,true);
        if(hit?.region!=='head') throw Error('Missed head');
        const res=ctx.enemies.applyDamage(e,{amount:105,type:'bullet',source:feature==='crown'?'awl':'harrow',load:'ap',point:hit.point.clone(),dir,
          bone:hit.bone,region:hit.region,force:24,headshotMult:2.5,severMult:1,surface:hit.surface});
        result={part:hit.surface?.part,killed:res.killed,armor:res.armour,outcome:ctx.enemies.model.foundKill.headOutcome};
      }
      if(feature && (n===32 || n===80 || n===131 || n===192 || n===251 || (feature==='crown' && n>=36 && n<=72 && n%6===0))) {
        result={frame:n, elapsed:ctx.time.elapsed-start, visible:b.getObjectByName('wound:face')?.children.map(o=>o.name)??[],
          pieces:ctx.gore.sliced.halves.length,spilled:ctx.gore.faces.snapshot(e.char)?.spilled,gone:e.char.organsGone};
        if(bleed) {
          const {spurts,pours}=ctx.gore;
          result.flow={pulsing:spurts.pumping,feeds:pours.feeds,streams:pours.streamingCount,pools:pours.poolCount};
        }
      }
      const center=local(0,feature==='crown' ? .115 : feature ? .055 : .09,.02), cam=r.camera;
      const t=Math.min(1,Math.max(0,(n-24)/33));
      if(bleed) {
        // Keep the horizon level, even when the head rolls through vertical.
        const arc=reverse ? -.94-1.66*Math.min(1,Math.max(0,(n-24)/58)) : .65+1.15*Math.min(1,Math.max(0,(n-24)/98));
        cam.position.copy(center).addScaledVector(front,Math.cos(arc)*.86).addScaledVector(right,-Math.sin(arc)*.86);
        cam.position.y+=.35+.22*t;
        cam.up.set(0,1,0);
      } else if(feature) {
        // A head may roll through vertical in the fall. Keep the camera up vector
        // clear of that pole, and ease out of the close-up while the body is in motion.
        const lift = Math.sin(t * Math.PI);
        if(feature==='crown') cam.position.copy(local(-.47+.56*t,.34+.23*t,.74+.22*lift));
        else cam.position.copy(local(.23*Math.cos(t*3),.08+.06*t,.72+.18*lift));
        cam.up.setFromMatrixColumn(b.matrixWorld,1).normalize();
      }
      else cam.position.copy(center).add(new V(.27+t*.04,.08+t*.68,.86-.96*t));
      cam.fov=feature?40:34;cam.updateProjectionMatrix();cam.lookAt(center);cam.updateMatrixWorld();
      r.render();
      return [canvas.toDataURL('image/jpeg',.96).split(',')[1],result];
    };
  }, {feature:process.env.FACE_CASE,bleed,reverse:process.env.REVERSE==='1'});
  const result=[];
  for(let n=0;n<(bleed?252:132);n++){
    const [jpg,hit]=await page.evaluate(i=>window.take(i),n);
    if(hit) result.push(hit);
    writeFileSync(h.outDir+'/'+String(n).padStart(4,'0')+'.jpg',Buffer.from(jpg,'base64'));
    if(bleed && n===24 && hit?.outcome!=='hole') break;
  }
  return process.env.FACE_CASE ? result : result[0];
}
