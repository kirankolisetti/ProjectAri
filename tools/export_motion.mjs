// Bake the game's 5′8″ rig for inspection in a glTF viewer or a DCC application.
// node tools/export_motion.mjs /path/to/Ari-5ft8-Motion.glb [clip-audit.json]
import {readFile, writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {registerHooks} from 'node:module';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';

const source=new URL('../character/ari.glb',import.meta.url);
const [destination,reportFile,heroFile]=process.argv.slice(2);
if (!destination || resolve(destination)===fileURLToPath(source)) {
  throw Error('Supply a separate output GLB path for the animation edition.');
}
if(reportFile && [resolve(destination),fileURLToPath(source)].includes(resolve(reportFile)))throw Error('Choose a separate JSON report path.');
const aliases=new Map([
  ['three',new URL('../vendor/three.module.js',import.meta.url).href],
  ['three/addons/loaders/GLTFLoader.js',new URL('../vendor/addons/GLTFLoader.js',import.meta.url).href]
]);
registerHooks({resolve(id,context,next) {
  return aliases.has(id)?{url:aliases.get(id),shortCircuit:true}:next(id,context);
}});
const T=await import('three');
const {GLTFLoader}=await import('three/addons/loaders/GLTFLoader.js');
const {createAri,legacyEyeSurfaces}=await import('../character/ari.js');
const file=await readFile(source),jsonLength=file.readUInt32LE(12);
const model=JSON.parse(file.toString('utf8',20,20+jsonLength));
// A private character built before the restoration may still contain both
// overlay meshes. Keep its node and bone indices stable when removing them.
for(const name of legacyEyeSurfaces){
  const index=model.meshes.findIndex(mesh=>mesh.name===name);
  if(index<0)continue;
  model.meshes.splice(index,1);
  for(const node of model.nodes){
    if(node.mesh===index){delete node.mesh;delete node.skin;delete node.weights;}
    else if(node.mesh>index)node.mesh--;
  }
}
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
  {name:'Sit on the sofa and stand',duration:5.2,options:t=>{
    const footwork=T.MathUtils.clamp(Math.min((t-.15)/.62,(5.06-t)/.62),0,1);
    const seated=T.MathUtils.clamp(Math.min((t-.77)*1.17,(4.44-t)*.98),0,1);
    const riseLoad=smooth(t,3.18,3.42)*(1-smooth(t,3.48,3.90));
    // The game sofa is 386 mm behind the approach, with 166 mm of backing steps.
    const rootZ=T.MathUtils.lerp(-.166*smooth(footwork,0,1),-.386,smooth(seated,0,1));
    sofaSupport.advance(1/60,seated,riseLoad);
    return {seated,seatHeight:.48,plantForSeat:footwork>0,seatFootwork:footwork,seatStepBack:.166,rootZ,riseLoad,
      compression:sofaSupport.compression,recline:sofaSupport.recline};
  }},
  {name:'Carry, sip and lower the tumbler',duration:4,options:t=>({
    holding:true,sip:smooth(t,1.05,1.9)*(1-smooth(t,2.5,3.35))
  })}
];
if(heroFile){
  const recording=JSON.parse(await readFile(heroFile,'utf8'));
  assert.equal(recording.hz,30);
  assert.ok(recording.frames.length>1 && recording.events.some(e=>e.name==='hero clockwise'&&e.outcome==='complete'),
    'Hero recording must contain a completed gameplay route');
  clips.push({name:'Tumbler, sofa, sip, rise and set down',duration:(recording.frames.length-1)/30,recording});
}
const validation=[],jointAudit={};
const angleA=new T.Quaternion(),angleB=new T.Quaternion();
function rotationDistance(track,index,other) {
  angleA.fromArray(track,index).normalize();angleB.fromArray(track,other).normalize();
  return T.MathUtils.radToDeg(angleA.angleTo(angleB));
}
for(const clip of clips) {
  const ari=await createAri(),skin=ari.root.getObjectByName('Skin');
  const nodeId=o=>loaded.parser.associations.get(o).nodes;
  // A carry clip begins with an established grip, just as it does after the
  // gameplay pickup has latched. Seated and walking clips begin standing.
  if(clip.recording){
    assert.deepEqual(clip.recording.bones,skin.skeleton.bones.map(b=>b.name));
    assert.deepEqual(clip.recording.morphs,skin.morphTargetDictionary);
  }else for(let i=0;i<60;i++)ari.update(1/60,clip.options(0));
  const tracks=[];
  const samples=[];
  for(const bone of skin.skeleton.bones) {
    const node=nodeId(bone);
    tracks.push({node,path:'rotation',read:()=>bone.quaternion.toArray(),
      rest:model.nodes[node].rotation||[0,0,0,1],values:[]});
    if(bone.name.endsWith('Hips')) tracks.push({node,path:'translation',read:()=>bone.position.toArray(),
      rest:model.nodes[node].translation||[0,0,0],values:[]});
  }
  if(clip.recording)tracks.push({node:root,path:'rotation',read:()=>ari.root.quaternion.toArray(),rest:[0,0,0,1],values:[]});
  tracks.push({node:root,path:'translation',read:()=>ari.root.position.toArray(),rest:[0,0,0],values:[]});
  tracks.push({node:nodeId(skin),path:'weights',read:()=>skin.morphTargetInfluences.slice(),
    rest:skin.morphTargetInfluences.map(()=>0),values:[]});
  const times=[],frames=Math.round(clip.duration*30);
  for(let frame=0;frame<=frames;frame++) {
    const live=clip.recording?.frames[frame];
    if(live){
      ari.root.position.fromArray(live.root);
      ari.root.quaternion.fromArray(live.root,3).normalize();
      for(const [i,bone] of skin.skeleton.bones.entries()){
        bone.position.fromArray(live.b[i]);bone.quaternion.fromArray(live.b[i],3).normalize();
      }
      skin.morphTargetInfluences.splice(0,live.m.length,...live.m);
    }else if(frame) for(let sub=0;sub<2;sub++) {
      const options=clip.options((frame-1)/30+(sub+1)/60);
      ari.root.position.z=options.rootZ??(ari.root.position.z+(options.speed||0)/60);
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
    ari.root.updateMatrixWorld(true);
    samples.push({time:frame/30, joints:live?live.j.map(j=>({
      position:new T.Vector3().fromArray(j),rotation:new T.Quaternion().fromArray(j,3).normalize()
    })):skin.skeleton.bones.map(bone=>({
      position:bone.getWorldPosition(new T.Vector3()), rotation:bone.getWorldQuaternion(new T.Quaternion())
    })), weights:skin.morphTargetInfluences.slice()});
  }
  const input=accessor(times,'SCALAR',1,true);
  const anim={name:clip.name,samplers:[],channels:[]};
  for(const {node,path,rest,values} of tracks) {
    const stored=values.some((v,i)=>Math.abs(v-rest[i%rest.length])>=1e-7);
    if(reportFile && path==='rotation' && node!==root){
      const joint=model.nodes[node].name.replace(/^mixamorig:?/,'');
      let excursion=0,increment=0;
      for(let i=4;i<values.length;i+=4){
        excursion=Math.max(excursion,rotationDistance(values,i,0));
        increment=Math.max(increment,rotationDistance(values,i,i-4));
      }
      (jointAudit[joint]??=[]).push(stored?[+excursion.toFixed(2),+increment.toFixed(2)]:null);
    }
    if(!stored)continue;
    const type={rotation:'VEC4',translation:'VEC3',weights:'SCALAR'}[path];
    const output=accessor(values,type,path==='weights'?1:rest.length);
    anim.channels.push({sampler:anim.samplers.length,target:{node,path}});
    anim.samplers.push({input,output,interpolation:'LINEAR'});
  }
  model.animations.push(anim);
  validation.push(samples);
}
model.buffers[0].byteLength=bytes;
const json=Buffer.from(JSON.stringify(model)),length=(json.length+3)&~3;
const header=Buffer.alloc(20),padding=Buffer.alloc(length-json.length,32),binHeader=Buffer.alloc(8);
header.write('glTF');header.writeUInt32LE(2,4);header.writeUInt32LE(28+length+bytes,8);
header.writeUInt32LE(length,12);header.write('JSON',16);
binHeader.writeUInt32LE(bytes);binHeader.write('BIN\0',4);
const result=Buffer.concat([header,json,padding,binHeader,...parts]);
const replay=await new GLTFLoader().parseAsync(result.buffer.slice(result.byteOffset,result.byteOffset+result.byteLength),'');
let checkedFrames=0,maxMm=0,maxDegrees=0;
for(const [index,clip] of replay.animations.entries()) {
  const mixer=new T.AnimationMixer(replay.scene),act=mixer.clipAction(clip);
  act.setLoop(T.LoopOnce,1);act.clampWhenFinished=true;act.play();
  const skin=replay.scene.getObjectByName('Skin');
  const position=new T.Vector3(),rotation=new T.Quaternion();
  for(const sample of validation[index]) {
    mixer.setTime(sample.time);replay.scene.updateMatrixWorld(true);
    for(const [i,bone] of skin.skeleton.bones.entries()){
      const joint=sample.joints[i], mm=1000*bone.getWorldPosition(position).distanceTo(joint.position);
      const deg=T.MathUtils.radToDeg(bone.getWorldQuaternion(rotation).normalize().angleTo(joint.rotation.normalize()));
      maxMm=Math.max(maxMm,mm);maxDegrees=Math.max(maxDegrees,deg);
      assert.ok(mm<.1 && deg<.05,clip.name+' '+bone.name+' at '+sample.time+' s: '+mm+' mm, '+deg+' degrees');
    }
    assert.ok(sample.weights.every((v,i)=>Math.abs(v-skin.morphTargetInfluences[i])<.0001),clip.name+' facial weights');
    checkedFrames++;
  }
  mixer.stopAllAction();mixer.uncacheRoot(replay.scene);
}
await writeFile(destination,result);
if(reportFile){
  const audit={sourceSha256:createHash('sha256').update(file).digest('hex'),sampleHz:30,
    clips:clips.map(c=>({name:c.name,seconds:c.duration})),
    values:['maximum local rotation from first frame (degrees)','largest consecutive-frame change (degrees)'],
    missingTrack:null,checkedFrames,maxReplayPositionErrorMm:maxMm,maxReplayRotationErrorDeg:maxDegrees,joints:jointAudit};
  await writeFile(reportFile,JSON.stringify(audit,null,2)+'\n');
}
console.log(JSON.stringify({clips:clips.length,checkedFrames,jointsPerFrame:52,maxMm,maxDegrees,destination}));
