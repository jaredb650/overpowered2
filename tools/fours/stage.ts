import { helmetShell } from '../../src/gore/stumps/helmet';
import { impacts } from './damage';
import * as T from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mulberry32 } from '../../src/core/math';
import { Kit } from '../../src/weapons/viewmodels/kit/kit';
import { VmMaterials } from '../../src/weapons/viewmodels/kit/materials';
import { actor, falls, type Take } from './actor';
import type { Clip } from '../../src/enemies/outpost/executions/fours/clip';
import { clips } from '../../src/enemies/outpost/executions/fours/scenes';

// A scuffed range floor. Seeded so the background stays still when stepping frames.
function floor() {
  const random = mulberry32(210);
  const canvas = document.createElement('canvas');
  const size = canvas.width = canvas.height = 2048;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#586472';
  ctx.fillRect(0,0,size,size);
  for(let i=0;i<8;i++){
    const n=8<<i;
    const layer=document.createElement('canvas');
    layer.width=layer.height=n;
    const paint=layer.getContext('2d')!;
    const data=paint.createImageData(n,n);
    for(let j=0;j<data.data.length;j+=4) {
      const grey=random()*235;
      data.data.set([grey,grey,grey,255],j);
    }
    paint.putImageData(data,0,0);
    ctx.globalAlpha=[.22,.08,.07,.07,.09,.09,.12,.175][i];
    ctx.drawImage(layer,0,0,size,size);
  }
  ctx.globalAlpha=1;
  for(let x=0;x<size;x+=512) for(let y=0;y<size;y+=512) {
    ctx.strokeStyle='rgba(215,227,237,.32)'; ctx.lineWidth=2;
    ctx.strokeRect(x+3,y+3,506,506);
    ctx.strokeStyle='rgba(20,24,31,.7)'; ctx.lineWidth=3;
    ctx.strokeRect(x,y,512,512);
    for(const a of [33,479]) for(const b of [33,479]){
      ctx.beginPath();ctx.arc(x+a,y+b,4,0,Math.PI*2);ctx.fillStyle='#373f46';ctx.fill();
    }
  }
  ctx.globalAlpha=.84;
  ctx.fillStyle='#d39547';ctx.fillRect(357,0,42,size);
  ctx.fillStyle='#cbd0c7';ctx.fillRect(332,0,9,size);
  for(let y=0;y<size;y+=128) ctx.fillRect(1640,y,19,72);
  for(let i=0;i<20000;i++){
    const x=random()*size,y=random()*size,r=random()**5*2+.4;
    ctx.globalAlpha=random()*.52;
    ctx.fillStyle=random()>.33?'#1d2430':'#cdd2d6';
    ctx.fillRect(x,y,r,r*.83);
    if(i%12===0){ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+random()*42-21,y+random()*60-30);ctx.lineWidth=.9;ctx.stroke();}
  }
  const map=new T.CanvasTexture(canvas);
  map.wrapS=map.wrapT=T.RepeatWrapping;
  map.repeat.set(12,12); map.offset.set(.51,.42);
  map.colorSpace=T.SRGBColorSpace;map.anisotropy=8;
  const plane=new T.Mesh(new T.PlaneGeometry(48,48),new T.MeshStandardMaterial({
    map,color:0xd2dce5,roughness:.65,metalness:.17,bumpMap:map,bumpScale:.002,
  }));
  plane.receiveShadow=true;
  plane.rotation.set(-Math.PI/2,0,-.37);
  return plane;
}

export async function stage(width:number) {
  const renderer = new T.WebGLRenderer({antialias:false,preserveDrawingBuffer:true});
  renderer.setSize(width,width*9/16);
  renderer.toneMapping=T.ACESFilmicToneMapping;
  renderer.toneMappingExposure=1.13;
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=T.PCFShadowMap;
  document.body.append(renderer.domElement);
  const scene = new T.Scene();
  const room = new RoomEnvironment();
  const pmrem = new T.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(room,.025).texture;
  scene.environmentIntensity=.39;
  room.dispose();
  pmrem.dispose();
  scene.background = new T.Color(0x26303b);
  scene.fog = new T.FogExp2(0x25303a,.098);
  const camera = new T.PerspectiveCamera(66,16/9,.015,32);
  const observer = new T.PerspectiveCamera(42,16/9,.015,32);
  scene.add(floor(),camera,new T.HemisphereLight(0xd4e5ff,0x8f99ad,.85));
  const key = new T.DirectionalLight(0xffedd6,2.55);
  key.position.set(-2,4,1.3);
  key.castShadow=true;
  key.shadow.mapSize.setScalar(2048);
  Object.assign(key.shadow.camera,{left:-2.7,right:2.7,bottom:-2.7,top:2.7,near:.2,far:10});
  key.shadow.normalBias=.004;
  key.shadow.bias=-.00009;
  key.shadow.radius=4;
  const rim = new T.DirectionalLight(0x85caff,3.1);
  rim.position.set(1.6,1,-2);
  scene.add(key,rim);
  const trooper = await actor(scene);
  trooper.mesh.geometry = helmetShell(trooper.mesh.geometry,true);
  const kit = new Kit(new VmMaterials({patch:m=>m}));
  const shadowCanvas=document.createElement('canvas');
  shadowCanvas.width=shadowCanvas.height=128;
  const ctx=shadowCanvas.getContext('2d')!;
  const grad=ctx.createRadialGradient(64,64,0,64,64,64);
  grad.addColorStop(0,'#fff');grad.addColorStop(.45,'rgba(255,255,255,.53)');grad.addColorStop(1,'rgba(255,255,255,0)');
  ctx.fillStyle=grad;ctx.fillRect(0,0,128,128);
  const contactMap=new T.CanvasTexture(shadowCanvas);
  const shadows=trooper.bones.slice(0,17).map((bone,i)=>{
    const mesh=new T.Mesh(new T.PlaneGeometry(),new T.MeshBasicMaterial({color:0,map:contactMap,transparent:true,depthWrite:false}));
    mesh.rotation.x=-Math.PI/2;
    scene.add(mesh);
    return ()=>{
      const p=bone.getWorldPosition(mesh.position);
      const r=i<5?.22:.093;
      mesh.material.opacity=.60/(1+Math.max(0,p.y-r)*6);
      mesh.scale.setScalar(r*3.4+p.y*1.4);
      p.y=.002;
    };
  });
  // Flecks shaken from kit and a small, delayed kick of dust from the slab.
  // Evaluate ballistics from the two event times, never from the previous frame.
  const rng = mulberry32(868);
  const grit = new T.InstancedMesh(new T.OctahedronGeometry(1),new T.MeshStandardMaterial({
    roughness:.55,metalness:.38,
  }),38);
  grit.frustumCulled=false;
  scene.add(grit);
  const chips = Array.from({length:grit.count},(_,i)=>{
    grit.setColorAt(i,new T.Color(i%4 ? 0x212733 : 0x8c999e));
    return {velocity:new T.Vector3(rng()*4-2,rng()*2.2+.12,rng()*4-2),size:.002+.005*rng(),delay:rng()*.021};
  });
  const axes=new T.Object3D();
  const dust=Array.from({length:10},()=>{
    const m=new T.Sprite(new T.SpriteMaterial({map:contactMap,transparent:true,depthWrite:false,
      blending:T.AdditiveBlending,color:0xaba797}));
    scene.add(m);
    return {m,x:rng()-.5,z:rng()-.5,delay:rng()*.048};
  });
  const contacts = new Map<Take,T.Vector3>();
  for(const [id,clip] of Object.entries(clips) as [Take,Clip][]) {
    const {head,back} = trooper.pose(id,clip.impact,clip.impact);
    const mark = id === 'face' ? head.add(new T.Vector3(0,0,.113)) :
      back;
    contacts.set(id,mark);
  }
  const damage=impacts(scene,trooper,clips,contacts);
  const instances = new Map<Take, { root:T.Group;view:T.Group;run:ReturnType<Clip['build']> }>();
  function sample(id:Take,t:number,angle:number) {
    const clip=clips[id];
    if(!instances.has(id)){
      const root = new T.Group(), view = new T.Group();
      scene.add(root);camera.add(view);
      const run=clip.build(kit,root,view);
      const socket=view.getObjectByName('contact');
      if(socket){
        run({t:clip.impact,camera,...trooper.pose(id,clip.impact,clip.impact)});
        contacts.set(id,socket.getWorldPosition(new T.Vector3()));
      }
      instances.set(id,{root,view,run});
    }
    instances.forEach(({root,view},key)=> root.visible=view.visible=key===id);
    kit.mats.uniforms.uClock.value=t;
    const markers=trooper.pose(id,t,clip.impact);
    const age=t-clip.impact, floorAge=age-falls[id][6];
    damage(id,age);
    const transfer=T.MathUtils.smoothstep(age,.016,.096);
    for (const [name,coat] of Object.entries(kit.mats.blood)) {
      const amount=transfer*(name==='handL'?.2:name==='handR'?.29:.57);
      coat.uBloodOn.value=amount;
      coat.uBloodA.value[0].set(.18,.24,-.954,.572);
      coat.uBloodB.value[0].set(amount,1,.73,.24);
    }
    grit.visible=age>=0 && age<.48;
    if(grit.visible) {
      chips.forEach(({velocity,size,delay},i)=>{
        const a=Math.max(0,age-delay);
        axes.position.copy(contacts.get(id)!).addScaledVector(velocity,a);
        axes.position.x+=falls[id][0]*a*3;
        axes.position.y-=5.5*a*a;
        axes.rotation.set(21*a,i+45*a,9*a);
        const r=axes.position.y > 0 ? size*(1-T.MathUtils.smoothstep(a,.19,.45)) : 0;
        axes.scale.set(r*.6,r,r*1.65);
        axes.updateMatrix();
        grit.setMatrixAt(i,axes.matrix);
      });
      grit.instanceMatrix.needsUpdate=true;
    }
    dust.forEach(({m,x,z,delay})=>{
      const a=Math.max(0,floorAge-delay);
      m.position.set(markers.ribs.x+x*(.7+1.1*a),.032+a*.28,markers.ribs.z+z*(.86+1.65*a));
      m.scale.setScalar(.17+a*.96);
      m.material.opacity=.26*T.MathUtils.smoothstep(a,0,.052)*(1-T.MathUtils.smoothstep(a,.065,.35));
    });
    shadows.forEach(fn=>fn());
    instances.get(id)!.run({t,camera,...markers});
    observer.position.set(1.85*angle,.92,.68);
    observer.lookAt(0,.47,-.10);
    renderer.render(scene,angle ? observer : camera);
  }
  // Accumulate a short shutter and rotated subpixel samples. This also avoids
  // sporadic dropped draws seen with multisampled canvas readback on EGL.
  const out = document.createElement('canvas');
  const height = out.height = width*9/16;
  out.width = width;
  const composite = out.getContext('2d',{alpha:false})!;
  const jitter = [[-.375,-.125],[.125,-.375],[-.125,.375],[.375,.125]];
  function frame(id:Take,t:number,angle=0,quality=false) {
    if (!quality) {
      sample(id,t,angle);
      return renderer.domElement.toDataURL('image/jpeg',.962).split(',')[1];
    }
    const eye = angle ? observer : camera;
    jitter.forEach(([x,y],i)=>{
      eye.setViewOffset(width,height,x,y,width,height);
      sample(id,T.MathUtils.clamp(t+(i-1.5)/600,0,clips[id].duration),angle);
      composite.globalAlpha = 1/(i+1);
      composite.drawImage(renderer.domElement,0,0);
    });
    eye.clearViewOffset();
    return out.toDataURL('image/jpeg',.975).split(',')[1];
  }
  const timings = Object.fromEntries(Object.entries(clips).map(([id,{duration,impact,clear}])=>[id,{duration,impact,clear,land:falls[id as Take][6]}]));
  function audit(id:Take) {
    const {impact,duration}=clips[id];
    const camera = new T.PerspectiveCamera(66,16/9,.015,32);
    const view = new T.Group(), root = new T.Group();
    camera.add(view);
    const run=clips[id].build(kit,root,view);
    const tip=view.getObjectByName('tip'), guard=view.getObjectByName('guard');
    const ray=new T.Raycaster();
    const events:number[]=[];
    // Sample the rendered cap of each prop in its own socket frame. Measuring
    // distance between the two model origins would also accept a glancing pass.
    const socket=view.getObjectByName('contact');
    if (socket) {
      const points=trooper.hat.geometry.attributes.position;
      const reach=(t:number)=>{
        run({t,camera,...trooper.pose(id,t,impact)});
        camera.updateMatrixWorld(true);
        const toLocal=socket.matrixWorld.clone().invert().multiply(trooper.hat.matrixWorld);
        const p=new T.Vector3();
        let gap=Infinity;
        for(let i=0;i<points.count;i++){
          p.fromBufferAttribute(points,i).applyMatrix4(toLocal);
          const distance=id==='stock'
            ? Math.max(Math.abs(p.x)-.021,Math.abs(p.y)-.041,p.z,-p.z-.02)
            : Math.max(Math.abs(p.x)-.016,-p.y-.002,p.y-.016,-p.z-.024,p.z-.039);
          gap=Math.min(gap,distance);
        }
        return gap;
      };
      if(reach(impact-1/60)<=0 || reach(impact)>.002) throw Error(id+' contact timing');
      events.push(impact);
    }
    let inside=false, maxRotation=0;
    const prior=new Map<T.Object3D,T.Quaternion>();
    const inspect=(o:T.Object3D)=>{
      const q=o.getWorldQuaternion(new T.Quaternion());
      const last=prior.get(o);
      if (last) maxRotation=Math.max(maxRotation,last.angleTo(q));
      prior.set(o,q);
    };
    for(let f=0;f<=duration*120;f++){
      const t=f/120;
      const markers=trooper.pose(id,t,impact);
      run({t,camera,...markers});
      camera.updateMatrixWorld(true);
      root.updateMatrixWorld(true);
      inspect(camera);
      view.traverseVisible(o=>{if(o instanceof T.Bone) inspect(o)});
      root.traverseVisible(inspect);
      trooper.bones.slice(0,17).forEach(inspect);
      if(tip && guard) {
        const a=guard.getWorldPosition(new T.Vector3());
        const ab=tip.getWorldPosition(new T.Vector3()).sub(a);
        ray.far=ab.length();
        ray.set(a,ab.normalize());
        trooper.mesh.computeBoundingSphere();
        const touches=ray.intersectObjects([trooper.mesh,trooper.hat],false).length>0;
        if(touches!==inside) events.push(t);
        inside=touches;
      }
    }
    const degrees=T.MathUtils.radToDeg(maxRotation);
    if(!Number.isFinite(degrees) || degrees>30) throw Error(id+' discontinuity '+degrees);
    if(clips[id].clear!==undefined && (events.length!==2||Math.abs(events[0]-impact)>.02)) {
      throw Error(id+' unexpected mesh contact '+events);
    }
    return {id,degrees,events};
  }
  return {frame,timings,audit};
}
