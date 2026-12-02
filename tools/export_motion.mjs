// Bake the game's 5′8″ rig for inspection in a glTF viewer or a DCC application.
// node tools/export_motion.mjs /path/to/Ari-5ft8-Motion.glb
import {readFile, writeFile} from 'node:fs/promises';
import {registerHooks} from 'node:module';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';

const source=new URL('../character/ari.glb',import.meta.url);
const destination=process.argv[2];
if (!destination || resolve(destination)===fileURLToPath(source)) {
  throw Error('Supply a separate output GLB path for the animation edition.');
}
const aliases=new Map([
  ['three',new URL('../vendor/three.module.js',import.meta.url).href],
  ['three/addons/loaders/GLTFLoader.js',new URL('../vendor/addons/GLTFLoader.js',import.meta.url).href]
]);
registerHooks({resolve(id,context,next) {
  return aliases.has(id)?{url:aliases.get(id),shortCircuit:true}:next(id,context);
}});
const T=await import('three');
const {GLTFLoader}=await import('three/addons/loaders/GLTFLoader.js');
const {createAri}=await import('../character/ari.js');
const file=await readFile(source),jsonLength=file.readUInt32LE(12);
const model=JSON.parse(file.toString('utf8',20,20+jsonLength));
const parts=[file.subarray(28+jsonLength)];
let bytes=parts[0].length, loaded;
// Pose evaluation needs the mesh and morphs. Original image bytes stay in the GLB.
globalThis.self=globalThis;
globalThis.createImageBitmap=async()=>({width:1,height:1});
GLTFLoader.prototype.loadAsync=async function(url) {
  const data=await readFile(new URL(url));
  loaded=await this.parseAsync(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength),'');
  return loaded;
};
const scene=model.scenes[model.scene],root=model.nodes.length;
model.nodes.push({name:'Apartment movement',children:scene.nodes});
scene.nodes=[root];
model.animations=[];

function accessor(values,type,size,timeline=false) {
  const floats=Float32Array.from(values);
  const buffer=Buffer.from(floats.buffer);
  const view=model.bufferViews.length;
  model.bufferViews.push({buffer:0,byteOffset:bytes,byteLength:buffer.length});
  parts.push(buffer);
  bytes+=buffer.length;
  const item={bufferView:view,componentType:5126,count:values.length/size,type};
  if(timeline) { item.min=[values[0]]; item.max=[values.at(-1)]; }
  return model.accessors.push(item)-1;
}

const smooth=(t,a,b)=>T.MathUtils.smoothstep(t,a,b);
const {createSeatSupport}=await import('../world/soft-seats.mjs');
const sofaSupport=createSeatSupport('sofa');
const floorTarget=new T.Vector3(-.075,.092,.332);
const clips=[
  {name:'Standing and blinking',duration:4,options:()=>({})},
  {name:'Walk and stop',duration:4,options:t=>({speed:1.35*smooth(t,.20,.67)*(1-smooth(t,2.98,3.34))})},
  {name:'Bend to the floor and recover',duration:3.2,options:t=>({
    reach:smooth(t,.22,.98)*(1-smooth(t,1.76,2.50)), reachTarget:floorTarget
  })},
  {name:'Sit on the sofa and stand',duration:4.4,options:t=>{
    const seated=Math.max(0,Math.min(1,(t-.23)*1.17,(3.91-t)*.98));
    const riseLoad=smooth(t,2.66,2.90)*(1-smooth(t,2.96,3.38));
    sofaSupport.advance(1/60,seated,riseLoad);
    return {seated,seatHeight:.48,plantForSeat:seated>0,riseLoad,
      compression:sofaSupport.compression,recline:sofaSupport.recline};
  }},
  {name:'Carry, sip and lower the tumbler',duration:4,options:t=>({
    holding:true,sip:smooth(t,1.05,1.9)*(1-smooth(t,2.5,3.35))
  })}
];
const validation=[];
for(const clip of clips) {
  const ari=await createAri(),skin=ari.root.getObjectByName('Skin');
  const nodeId=o=>loaded.parser.associations.get(o).nodes;
  for(let i=0;i<45;i++)ari.update(1/60,{});
  const tracks=[];
  for(const bone of skin.skeleton.bones) {
    const node=nodeId(bone);
    tracks.push({node,path:'rotation',read:()=>bone.quaternion.toArray(),
      rest:model.nodes[node].rotation||[0,0,0,1],values:[]});
    if(bone.name.endsWith('Hips')) tracks.push({node,path:'translation',read:()=>bone.position.toArray(),
      rest:model.nodes[node].translation||[0,0,0],values:[]});
  }
  tracks.push({node:root,path:'translation',read:()=>ari.root.position.toArray(),rest:[0,0,0],values:[]});
  tracks.push({node:nodeId(skin),path:'weights',read:()=>skin.morphTargetInfluences.slice(),
    rest:skin.morphTargetInfluences.map(()=>0),values:[]});
  const times=[],frames=Math.round(clip.duration*30);
  for(let frame=0;frame<=frames;frame++) {
    if(frame) for(let sub=0;sub<2;sub++) {
      const options=clip.options((frame-1)/30+(sub+1)/60);
      ari.root.position.z+=(options.speed||0)/60;
      ari.update(1/60,options);
    }
    times.push(frame/30);
    for(const track of tracks) {
      let v=track.read();
      if(track.path==='rotation' && track.values.length) {
        const offset=track.values.length-4;
        if(v.reduce((dot,x,i)=>dot+x*track.values[offset+i],0)<0) v=v.map(x=>-x);
      }
      track.values.push(...v);
    }
    if([0,Math.floor(frames*.36),Math.floor(frames*.70),frames].includes(frame)) {
      ari.root.updateMatrixWorld(true);
      validation.push({clip:clip.name,time:frame/30,
        points:['Head','RightHand','RightHandThumb3','RightHandIndex3','LeftFoot'].map(end=>skin.skeleton.bones.find(b=>b.name.endsWith(end))
          .getWorldPosition(new T.Vector3()))});
    }
  }
  const input=accessor(times,'SCALAR',1,true);
  const anim={name:clip.name,samplers:[],channels:[]};
  for(const {node,path,rest,values} of tracks) {
    if(values.every((v,i)=>Math.abs(v-rest[i%rest.length])<1e-7)) continue;
    const type={rotation:'VEC4',translation:'VEC3',weights:'SCALAR'}[path];
    const output=accessor(values,type,path==='weights'?1:rest.length);
    anim.channels.push({sampler:anim.samplers.length,target:{node,path}});
    anim.samplers.push({input,output,interpolation:'LINEAR'});
  }
  model.animations.push(anim);
}
model.buffers[0].byteLength=bytes;
const json=Buffer.from(JSON.stringify(model)),length=(json.length+3)&~3;
const header=Buffer.alloc(20),padding=Buffer.alloc(length-json.length,32),binHeader=Buffer.alloc(8);
header.write('glTF');header.writeUInt32LE(2,4);header.writeUInt32LE(28+length+bytes,8);
header.writeUInt32LE(length,12);header.write('JSON',16);
binHeader.writeUInt32LE(bytes);binHeader.write('BIN\0',4);
const result=Buffer.concat([header,json,padding,binHeader,...parts]);
const replay=await new GLTFLoader().parseAsync(result.buffer.slice(result.byteOffset,result.byteOffset+result.byteLength),'');
for(const clip of replay.animations) {
  const mixer=new T.AnimationMixer(replay.scene),act=mixer.clipAction(clip);
  act.setLoop(T.LoopOnce,1);act.clampWhenFinished=true;act.play();
  const skin=replay.scene.getObjectByName('Skin');
  for(const sample of validation.filter(v=>v.clip===clip.name)) {
    mixer.setTime(sample.time);replay.scene.updateMatrixWorld(true);
    for(const [i,end] of ['Head','RightHand','RightHandThumb3','RightHandIndex3','LeftFoot'].entries()) {
      const pos=skin.skeleton.bones.find(b=>b.name.endsWith(end)).getWorldPosition(new T.Vector3());
      assert.ok(pos.distanceTo(sample.points[i])<.0001,clip.name+' '+end+' differs from game pose');
    }
  }
  mixer.stopAllAction();mixer.uncacheRoot(replay.scene);
}
await writeFile(destination,result);
console.log('Wrote and replayed '+clips.length+' clips:',destination);
