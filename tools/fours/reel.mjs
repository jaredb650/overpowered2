// After WIDTH=1920 FPS=60 node tools/fours/render.mjs
// node tools/fours/reel.mjs — local review exports using the game's foley.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, symlinkSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

const out = resolve(process.env.OUT || 'tools/out/fours');
const timings = JSON.parse(readFileSync(out+'/timings.json','utf8'));
const fps=60, hz=48000;
const ffmpeg = (...args)=>execFileSync('ffmpeg',['-y','-loglevel','error',...args],{maxBuffer:10000000});
const effects = {
  face: [['kick_swing',-.192,.38],['kick_impact',0,.64],['armour/armour_crunch',.007,.25],['player_footstep1',.395,.18]],
  ribs: [['kick_swing',-.211,.4,.88],['ragdoll/ragdoll_slam_heavy_3',-.008,.55],['kick_impact',0,.51,.84],['player_footstep2',.403,.16]],
  stock: [['ragdoll/ragdoll_gear_rattle_3',-.34,.15],['exec/exec_spear_face_woosh',-.207,.35,1.08],['armour/armour_crunch',0,.61,.87],['ragdoll/ragdoll_armor_thud_2',-.01,.41],['guns/gimlet_mag_in',.54,.13]],
  pistol: [['exec/exec_spear_chop2_woosh',-.095,.31,1.18],['ragdoll/ragdoll_armor_thud_1',-.01,.42],['kick_impact',0,.55,1.27],['ragdoll/ragdoll_gear_rattle_2',.04,.19]],
  sword: [['katana/katana_stab_owner_1',-.15,.34],['katana/katana_stab_hit_owner_1',-.045,.62],['katana/katana_hit_armor_1',0,.26],['katana/katana_stab_rip_1',.414,.39]],
  claymore: [['claymore/claymore_guard_raise',-.485,.24],['claymore/claymore_thrust',-.175,.43],['claymore/claymore_hit_armor',0,.68],['claymore/claymore_flesh_hit',.01,.27],['katana/katana_stab_rip_2',.475,.35,.8],['claymore/claymore_blood_slide',.61,.17]],
};
const land = [.355,.315,.234,.305,.302,.235];
const cuts=[], chunks=[];
let offset=0;
const tmp=mkdtempSync(out+'/frames-');
for (const [index,[name,{impact,duration}]] of Object.entries(timings).entries()) {
  const count=Math.ceil(fps*duration);
  const samples=new Float32Array(count*hz/fps*2);
  const cues=[
    ['ragdoll/ragdoll_rustle_'+(1+index%5),.043-impact,.12],
    ['exec/stomp_sub_'+(1+index%2),0,.44],
    ['gore/body_fall_concrete_'+(1+index%5),land[index]-.01,.32],
    ['ragdoll/ragdoll_gear_rattle_'+(1+index%5),land[index]+.037,.16],
    ...effects[name],
    ...(index===1 ? [['gore3/blood_squish_short',.001,.31]] : index<4
      ? [['gore3/head_burst_'+(1+index),.008,.39],['ragdoll/ragdoll_armor_thud_4',.52,.17]]
      : [['gore3/blood_spray_1',.004,.34],['gore3/blood_spray_short',index===4?.546:.685,.46]]),
  ];
  for(const [file,delta,gain,pitch=1] of cues){
    const buf=ffmpeg('-i','public/audio/sfx/'+file+'.mp3','-ar',String(Math.round(hz/pitch)),'-ac','2','-f','f32le','-');
    const sound=new Float32Array(buf.buffer,buf.byteOffset,buf.byteLength/4);
    let peak=.01;
    for(const x of sound) peak=Math.max(peak,Math.abs(x));
    const start=Math.round((impact+delta)*hz)*2;
    for(let i=Math.max(0,-start);i<sound.length && start+i<samples.length;i++) samples[start+i]+=sound[i]*gain/peak;
  }
  for(let i=0;i<samples.length;i++){
    const fade=Math.min(1,i/(hz*.03),(samples.length-i)/(hz*.15));
    samples[i]=.94*fade*Math.tanh(1.48*samples[i]);
  }
  chunks.push(Buffer.from(samples.buffer));
  cuts.push({name,start:offset,count,hit:Math.round(impact*fps)});
  for(let i=0;i<count;i++) symlinkSync(out+'/'+name+'_seq/'+String(i).padStart(4,'0')+'.jpg',tmp+'/'+String(offset+i).padStart(4,'0')+'.jpg');
  offset+=count;
}
writeFileSync(out+'/cuts.json',JSON.stringify(cuts));
writeFileSync(tmp+'/mix.raw',Buffer.concat(chunks));
try {
  ffmpeg('-framerate','60','-i',tmp+'/%04d.jpg','-f','f32le','-ar','48000','-ac','2','-i',tmp+'/mix.raw',
    '-c:v','libx264','-threads','8','-preset','fast','-crf','16','-g','60','-force_key_frames',cuts.map(c=>c.start/fps).join(','),
    '-vf','scale=out_color_matrix=bt709:out_range=tv,format=yuv420p','-colorspace','bt709','-color_trc','bt709','-color_primaries','bt709',
    '-c:a','aac','-b:a','192k','-movflags','+faststart',out+'/All-fours.mp4');
} finally { rmSync(tmp,{recursive:true}); }
ffmpeg('-i',out+'/All-fours.mp4','-vf','scale=960:540:flags=lanczos','-c:v','libx264','-preset','fast','-threads','8','-crf','23','-g','30',
  '-c:a','aac','-b:a','112k','-movflags','+faststart',out+'/compact.mp4');
ffmpeg('-ss',String((cuts[4].start+cuts[4].hit+7)/60),'-i',out+'/compact.mp4','-frames:v','1','-q:v','3',out+'/poster.jpg');
