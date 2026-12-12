import * as T from 'three';
import { HumanoidBone as H } from '../../src/characters/rig';
import { buildStump, fitFor } from '../../src/gore/stumps';
import { mulberry32 } from '../../src/core/math';
import { falls, type actor, type Take } from './actor';
import type { Clip } from '../../src/enemies/outpost/executions/fours/clip';

type Body = Awaited<ReturnType<typeof actor>>;
const V = T.Vector3;
const smooth = T.MathUtils.smoothstep;
const blade = (id:Take) => id==='sword'||id==='claymore'||id==='furrow';
const cranial = (id:Take) => id==='face'||id==='stock'||id==='pistol';

// Paint in the bind frame so the mark survives skinning and the collapse.
// Channels are age, zone, opening size and time relative to blade release.
function stain(material:T.MeshStandardMaterial) {
  const state = new T.Vector4();
  const original = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey=()=>key+':fours';
  material.onBeforeCompile=function(shader,renderer){
    original.call(this,shader,renderer);
    shader.uniforms.fours={value:state};
    shader.vertexShader='uniform vec4 fours;\n'+shader.vertexShader.replace('#include <skinning_vertex>',`
      if (fours.x>0. && fours.y==1.) {
        float d = length((position - vec3(.17,1.27,-.01))*vec3(1.,1.23,.84));
        transformed.x -= .064 * (1.-smoothstep(.035,.168,d)) * smoothstep(0.,.043,fours.x);
      }
      #include <skinning_vertex>`);
    shader.fragmentShader='uniform vec4 fours;\n'+shader.fragmentShader.replace('diffuseColor.rgb = sAlb;',`
      if (fours.x>0.) {
        bool back = fours.y==2.;
        bool side = fours.y==1.;
        vec3 delta = vBind - (back ? vec3(0.,1.37,-.226) : (side ? vec3(.16,1.27,-.01) : vec3(0.,1.55,0.)));
        vec2 xy = back ? delta.xy : delta.zy;
        float n = sin(163.*xy.x+3.*sin(xy.y*70.))*sin(135.*xy.y+sin(200.*xy.x));
        float grain = fract(52.982*fract(dot(floor(xy*565.),vec2(.06711,.00584))));
        float flood = smoothstep(0.,.18,fours.x) + .69*smoothstep(-.035,.34,fours.w);
        float r = length(delta*vec3(1.,1.,back?.64:1.));
        float radius = (back ? .138 : side ? .178 : .236) * (.37+.63*flood);
        float field = r/radius + .154*n + .09*grain;
        float mask = 1.-smoothstep(.74,1.,field);
        vec2 cell = xy*48.;
        vec2 k = floor(cell);
        vec2 seed = fract(sin(vec2(dot(k,vec2(14.61,8.7)),dot(k,vec2(78.1,95.3))))*364.98);
        float points = (1.-smoothstep(.1,.15,length(fract(cell)-seed))) * step(.53,seed.x);
        mask=max(mask,points*(1.-smoothstep(1.,1.87,field)));
        float slit = length(vec2(xy.x*.81+xy.y*.48,xy.y*2.05-xy.x*1.21)) / fours.z;
        float opening = (back || side) ? (1.-smoothstep(.81,1.12,slit+n*.13)) * (1.-smoothstep(.07,.118,r)) : 0.;
        vec3 wet = vec3(.165,.001,.002)*(.67+.28*n+.21*grain);
        wet = mix(wet,vec3(.023,.0002,.001),opening);
        sAlb=mix(sAlb,wet,mask*.996);
        sMetal*=1.-mask;
        sEmis*=1.-mask;
        sRough=mix(sRough,.39+.084*grain+.29*opening,mask);
        sWoundH+=mask*(.0013*n+.00038*grain)-opening*.012;
      }
      diffuseColor.rgb = sAlb;`);
  };
  return state;
}

// Swap only the affected part of the actor. Keep the intact index for seeks,
// and throw a detached copy of the shell from the exact impact transform.
function breakaway(scene:T.Scene, body:Body) {
  const {mesh,hat,bones}=body;
  const intact=mesh.geometry.index!;
  const joints=mesh.geometry.attributes.skinIndex;
  const indices:number[]=[];
  const head=(i:number)=>[H.head,H.neck].some(k=>joints.getX(i)===k);
  for(let i=0;i<intact.count;i+=3){
    const a=intact.getX(i), b=intact.getX(i+1), c=intact.getX(i+2);
    if(!head(a)&&!head(b)&&!head(c)) indices.push(a,b,c);
  }
  const cut=new T.Uint32BufferAttribute(indices,1);
  const fit=fitFor('trooper');
  const parts = {
    face: buildStump('neckhole',fit),
    stock: buildStump('brainpan',fit),
    pistol: buildStump('shear',fit),
  };
  bones[H.neck].add(parts.face);
  bones[H.head].add(parts.stock,parts.pistol);
  const shell=hat.clone();
  scene.add(shell);
  const pivot=new V(0,.123,0);
  const initial=new Map<Take,{p:T.Vector3,q:T.Quaternion}>();
  return (id:Take,age:number)=>{
    const broken=cranial(id)&&age>.015;
    if(!initial.has(id)) initial.set(id,{p:hat.localToWorld(pivot.clone()),q:hat.getWorldQuaternion(new T.Quaternion())});
    mesh.geometry.setIndex(broken?cut:intact);
    hat.visible=!broken;
    for(const [name,part] of Object.entries(parts)) part.visible=broken && id===name;
    shell.visible=broken;
    if(!broken)return;
    const a=age-.015, {p,q}=initial.get(id)!;
    const direction=id==='stock'?1:-1;
    const speed=id==='face'?1.16:id==='stock'?.85:1.23;
    const land=(speed+Math.sqrt(speed*speed+19.62*(p.y-.127)))/9.81;
    const b=Math.max(0,a-land);
    const travel=Math.min(a,land)+.11*(1-Math.exp(-b*5));
    shell.position.copy(p);
    shell.position.x+=direction*2.04*travel;
    shell.position.z-=(id==='face'?2.67:.79)*travel;
    shell.position.y=b>0?.127+Math.max(0,b*(.82-4.905*b)):p.y+a*(speed-4.905*a);
    shell.quaternion.setFromAxisAngle(new V(.7,direction,-.5).normalize(),travel*13).multiply(q);
    shell.position.sub(pivot.clone().applyQuaternion(shell.quaternion));
  };
}

export function impacts(scene:T.Scene,body:Body,clips:Record<Take,Clip>,contacts:Map<Take,T.Vector3>) {
  const surface=stain(body.mesh.material);
  const swap=breakaway(scene,body);
  const origins=new Map<Take,T.Vector3>();
  const landings=new Map<Take,T.Vector3>();
  for(const [id,clip] of Object.entries(clips) as [Take,Clip][]) {
    body.pose(id,clip.impact,clip.impact);
    swap(id,0);
    const rested=body.pose(id,clip.duration,clip.impact);
    const at = id==='face' ? body.bones[H.neck].getWorldPosition(new V())
      : cranial(id) ? rested.head : id==='ribs' ? rested.ribs.add(new V(.114,0,-.06)) : rested.back;
    landings.set(id,at);
    origins.set(id,body.pose(id,clip.clear ?? clip.impact,clip.impact).back);
  }
  const spray = droplets(scene);
  const flow=bleed(scene);
  const opening = splitPlate(body.bones[H.chest]);
  return (id:Take,age:number)=>{
    swap(id,age);
    const release=blade(id)?age-(clips[id].clear!-clips[id].impact):-1;
    opening(id,age,release);
    surface.set(age,blade(id)?2:id==='ribs'?1:0,id==='claymore'?.086:.059,release);
    spray(id,age,contacts.get(id)!,release,origins.get(id)!,landings.get(id)!);
    const source=cranial(id) ? body.bones[H.neck].localToWorld(new V(0,.048,0))
      : body.bones[H.chest].localToWorld(id==='ribs'?new V(.131,.02,-.04):new V(0,.12,-.231));
    flow(id,age,release,source);
  };
}

// A handful of coherent fans break into smaller beads. Each analytic path
// ends in a stain at its own floor intersection, even when scrubbing backwards.
function droplets(scene:T.Scene) {
  const random=mulberry32(5143), count=480;
  const fluid=new T.SphereGeometry(1,7,7);
  const vertices=fluid.attributes.position;
  for(let i=0;i<vertices.count;i++){
    const y=vertices.getY(i);
    const taper=.69+.35*y+.13*Math.sin(7*y);
    vertices.setXYZ(i,vertices.getX(i)*taper+.14*y*y,y,vertices.getZ(i)*taper);
  }
  fluid.computeVertexNormals();
  const drops=new T.InstancedMesh(fluid,
    new T.MeshStandardMaterial({roughness:.36,metalness:.04,envMapIntensity:.15}),count);
  const stains=new T.InstancedMesh(new T.CircleGeometry(1,11),
    new T.MeshStandardMaterial({roughness:.53,envMapIntensity:.1,polygonOffset:true,polygonOffsetFactor:-2}),count);
  drops.frustumCulled=stains.frustumCulled=false;
  scene.add(drops,stains);
  const axis=new V(0,1,0),vel=new V(),temp=new T.Object3D();
  const seeds=Array.from({length:count},(_,i)=>{
    const group=i%23;
    const stream=i%32<8;
    const angle=group*2.4+(random()-.5)*(stream?.095:1.4);
    const radial=(.56+2.43*(group/23))*(stream?.75+.4*random():.23+1.04*random());
    const height=.63+1.72*Math.abs(Math.sin(group*4.3))+(random()-.5)*(stream?.15:2.53);
    const size=(.0018+.0096*random()**3)*(stream?.94:.74);
    const color=new T.Color().setRGB(.055+.155*random(),.0007,.0014);
    drops.setColorAt(i,color);
    stains.setColorAt(i,color.multiplyScalar(.51));
    return {x:radial*Math.cos(angle),z:radial*Math.sin(angle),height,size,stream,delay:random()**1.5*(stream?.074:.159)};
  });
  const pool=new T.Group();
  scene.add(pool);
  const mat=new T.MeshStandardMaterial({color:0x470208,roughness:.4,envMapIntensity:.13,polygonOffset:true,polygonOffsetFactor:-1});
  const geo=new T.CircleGeometry(1,96);
  const coords=geo.attributes.position;
  for(let i=1;i<coords.count;i++){
    const a=Math.atan2(coords.getY(i),coords.getX(i));
    const r=.87+.084*Math.cos(7*a)+.064*Math.cos(13*a)+.05*Math.sin(29*a)+.043*Math.sin(4*a);
    coords.setXY(i,r*Math.cos(a),r*Math.sin(a));
  }
  for(let i=0;i<38;i++){
    const puddle=new T.Mesh(geo,mat);
    const a=random()*6.28,r=i===0?0:random()*.24;
    puddle.rotation.set(-Math.PI/2,0,a);
    puddle.position.set(Math.sin(a)*r,.001+i*.000005,Math.cos(a)*r*.72);
    puddle.scale.setScalar(i===0?.138:.009+.13*random()**2);
    pool.add(puddle);
  }
  const cloud=document.createElement('canvas');
  cloud.width=cloud.height=128;
  const ctx=cloud.getContext('2d')!;
  for(let i=0;i<240;i++){
    const a=random()*6.28,d=.8*Math.sqrt(random());
    const x=64+Math.cos(a)*d*64,y=64+Math.sin(a)*d*64,r=3+random()*17;
    const g=ctx.createRadialGradient(x,y,0,x,y,r);
    g.addColorStop(0,'rgba(255,255,255,.31)');g.addColorStop(1,'rgba(255,255,255,0)');
    ctx.fillStyle=g;ctx.fillRect(x-r,y-r,2*r,2*r);
  }
  const map=new T.CanvasTexture(cloud);
  const mist=Array.from({length:17},(_,i)=>{
    const m=new T.Sprite(new T.SpriteMaterial({map,color:0x620008,transparent:true,depthWrite:false,rotation:i*2.4}));
    scene.add(m);
    return {m,delay:random()*.059,v:new V(random()*2.3-1.15,random()*2-.52,random()*2-1)};
  });
  return (id:Take,age:number,hit:T.Vector3,release:number,exit:T.Vector3,rest:T.Vector3)=>{
    const back=blade(id),head=cranial(id);
    const [dx,dz,,,,,land]=falls[id];
    const weight=id==='claymore'?1.27:id==='ribs'?.84:1;
    mist.forEach(({m,delay,v},i)=>{
      const late=back&&i>9;
      const t=(late?release:age)-delay;
      m.visible=t>0&&t<.32;
      if(!m.visible)return;
      m.position.copy(late?exit:hit).addScaledVector(v,t);
      m.position.y+=t*((back?.72:.25)-1.9*t);
      m.position.x+=t*dx*3.5;
      m.scale.setScalar(weight*(.047+t*1.75));
      m.material.opacity=(back?.27:.151)*smooth(t,0,.05)*(1-smooth(t,.05,.32));
    });
    let n=0,m=0;
    if(age>0)for(let i=0;i<(back?count:head?334:209);i++){
      const s=seeds[i],pull=i>=271&&back;
      const t=(pull?release:age)-s.delay;
      if(t<0)continue;
      const o=pull?exit:hit;
      const x=s.x*(back?1:.83)+ (back ? (pull?(id==='sword'?.72:-.65):0) : dx*4.1);
      const z=s.z*(back?.83:.95)+(back?0:dz*4.4);
      const y=s.height*(pull?1.27:back?1.02:.79)-(head?.55:0);
      const end=(y+Math.sqrt(y*y+19.62*o.y))/9.81;
      const r=s.size*weight*(back?1.17:1)*(1-.3*smooth(t,.11,.36));
      if(t<end){
        temp.position.copy(o).addScaledVector(vel.set(x,y-4.905*t,z),t);
        vel.y=y-9.81*t;
        temp.quaternion.setFromUnitVectors(axis,vel.normalize());
        const elongation=s.stream?1.75+2.45*(1-smooth(t,.04,.18)):1.75;
        temp.scale.set(r,r*elongation,r*.74);
        temp.updateMatrix();
        drops.setMatrixAt(n++,temp.matrix);
      }else{
        temp.position.set(o.x+x*end,.0013+(i%17)*.00001,o.z+z*end);
        temp.rotation.set(-Math.PI/2,0,Math.atan2(-z,x));
        const radius=r*(.12+2.46*smooth(t,end,end+.045));
        temp.scale.set(radius*(1+.54*Math.hypot(x,z)),radius,1);
        temp.updateMatrix();
        stains.setMatrixAt(m++,temp.matrix);
      }
    }
    drops.count=n; stains.count=m;
    drops.instanceMatrix.needsUpdate=stains.instanceMatrix.needsUpdate=true;
    pool.position.set(rest.x,0,rest.z);
    pool.scale.setScalar(weight*smooth(age,land-.035,land+.524)*(back?1.4:1.16));
    pool.visible=age>land-.035;
  };
}

// Raised, split edges of the back plate. A dark recessed centre and
// independently buckled sides keep the cut legible under the moving light.
function splitPlate(chest:T.Bone){
  const rand=mulberry32(712);
  const ring=48,points:number[]=[],colors:number[]=[],indices:number[]=[];
  const tones=[0x170002,0x370106,0x89090d,0x660408,0x440305];
  const widths=[.01,.56,.77,1,1.28];
  const raises=[.003,.005,.011,.007,-.006];
  for(let i=0;i<ring;i++){
    const a=i*2*Math.PI/ring;
    const jag=.83+rand()*.28;
    const flap=.29+rand()*1.15;
    for(let j=0;j<5;j++){
      points.push(Math.cos(a)*jag*widths[j]*.068,Math.sin(a)*jag*widths[j]*.026,-raises[j]*(j>1?flap:1));
      colors.push(...new T.Color(tones[j]).multiplyScalar(.76+.61*rand()).toArray());
      if(j===4)continue;
      const l=5*i+j,r=5*((i+1)%ring)+j;
      indices.push(l,r,l+1,l+1,r,r+1);
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(points,3));
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  g.setIndex(indices);
  g.computeVertexNormals();
  const hole=new T.Mesh(g,new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,roughness:.39,envMapIntensity:.18}));
  hole.position.set(0,.12,-.227);
  hole.rotation.z=.53;
  chest.add(hole);
  return (id:Take,age:number,release:number)=>{
    hole.visible=blade(id)&&age>0;
    const spread=smooth(age,0,.083)*(id==='claymore'?1.24:.98);
    hole.scale.set(spread,spread*(.68+.5*smooth(release,-.03,.058)),spread);
  };
}

// Secondary jets start at the moving surface. Sample each burst by its
// local flight time so the jet thins into separate beads at its leading edge.
function bleed(scene:T.Scene){
  const jets=new T.InstancedMesh(new T.SphereGeometry(1,7,5),new T.MeshStandardMaterial({
    roughness:.31,envMapIntensity:.14,metalness:.04,
  }),360);
  scene.add(jets);
  jets.frustumCulled=false;
  const temp=new T.Object3D(), up=new V(0,1,0), velocity=new V();
  const random=mulberry32(7247);
  const tracks=Array.from({length:10},(_,i)=>{
    const a=i*2.4;
    const speed=.8+random()*.9;
    return {x:Math.cos(a)*speed,y:1.14+1.15*random(),z:Math.sin(a)*speed,delay:.036*random()};
  });
  for(let i=0;i<360;i++) jets.setColorAt(i,new T.Color().setRGB(.16+random()*.09,.001,.002));
  return (id:Take,age:number,release:number,o:T.Vector3)=>{
    const back=blade(id);
    let count=0;
    tracks.forEach(({x,y,z,delay},i)=>{
      const out=back&&i>=4;
      if(!back&&i>3)return;
      const t=(out?release:age)-delay-(out?0:.042);
      if(t<0||t>.42)return;
      for(let j=0;j<36;j++){
        const flight=.005*j;
        const birth=t-flight;
        if(birth<0||birth>.211)continue;
        const f=(1-smooth(birth,.038,.211))*(1-smooth(t,.26,.42));
        const phase=46*birth+i;
        const vx=(x+(out?(id==='sword'?.65:-.67):0))*f+.11*Math.sin(phase);
        const vy=(back?y:y-.87)*f;
        const vz=z*f+.08*Math.cos(phase);
        temp.position.copy(o).addScaledVector(velocity.set(vx,vy-4.905*flight,vz),flight);
        if(temp.position.y<0)continue;
        velocity.y-=4.905*flight;
        const r=(back?.009:.006)*Math.sqrt(f)*(.87+.17*Math.sin(phase))*(1-.92*smooth(flight,.02,.18));
        const h=Math.max(r,velocity.length()*.0056);
        temp.scale.set(r,h,r);
        temp.quaternion.setFromUnitVectors(up,velocity.normalize());
        temp.updateMatrix();
        jets.setMatrixAt(count++,temp.matrix);
      }
    });
    jets.count=count;
    jets.instanceMatrix.needsUpdate=true;
  };
}
