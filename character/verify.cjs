// Node 22.15+. Exercise the shipped rig and the same animation code the game runs.
// Texture decoding and drawing need a browser. All geometry and skinning are real.
const { registerHooks } = require('node:module');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const { readFileSync } = require('node:fs');
const assert = require('node:assert/strict');

const base = pathToFileURL(path.resolve(__dirname, '..') + path.sep);
const imports = new Map([
  ['three', 'vendor/three.module.js'],
  ['three/addons/loaders/GLTFLoader.js', 'vendor/addons/GLTFLoader.js']
]);
registerHooks({
  resolve(specifier, context, next) {
    return imports.has(specifier) ? { url: new URL(imports.get(specifier), base).href, shortCircuit: true } : next(specifier, context);
  }
});

// Track one physical skin vertex under each midfoot throughout flat midstance.
// Using the same vertex captures fore/aft skating even when sole height is correct.
function soleMarkers(skin, THREE) {
  const vertices = skin.geometry.getAttribute('position');
  const point = new THREE.Vector3();
  return ['RightFoot', 'LeftFoot'].map((name, i) => {
    const ankle = skin.skeleton.bones.find(b => b.name.endsWith(name)).getWorldPosition(new THREE.Vector3());
    let best = Infinity, index = -1;
    for (let j = 0; j < vertices.count; j++) {
      if (vertices.getY(j) >= .075) continue;
      skin.getVertexPosition(j, point).applyMatrix4(skin.matrixWorld);
      if (Math.abs(point.x - ankle.x) > .07) continue;
      const distance = point.y + .08 * Math.abs(point.z - ankle.z - .035);
      if (distance < best) { best = distance; index = j; }
    }
    assert.ok(index >= 0, 'Missing sole marker on ' + name);
    return { index, phaseOffset: i * .5, start: new THREE.Vector3(), active: false, cycles: 0 };
  });
}

function measureMidstanceDrift(ari, THREE, speed, fps) {
  const skin = ari.root.getObjectByName('Skin');
  const feet = soleMarkers(skin, THREE), point = new THREE.Vector3();
  let maxDrift = 0;
  for (let frame = 0; frame < fps * 20; frame++) {
    ari.root.position.z += speed / fps;
    ari.update(1 / fps, {speed});
    if (frame < fps * 3) continue;
    ari.root.updateMatrixWorld(true);
    for (const foot of feet) {
      const phase = (ari.state.phase + foot.phaseOffset) % 1;
      if (phase < .12 || phase > .40) { foot.active = false; continue; }
      skin.getVertexPosition(foot.index, point).applyMatrix4(skin.matrixWorld);
      assert.ok(point.y > -.002 && point.y < .018, 'Midfoot marker lost ground contact');
      if (!foot.active) {
        foot.start.copy(point);
        foot.active = true;
        foot.cycles++;
      }
      maxDrift = Math.max(maxDrift, Math.hypot(point.x - foot.start.x, point.z - foot.start.z));
    }
  }
  assert.ok(feet.every(foot => foot.cycles >= 3), 'Too few measured footfalls');
  return maxDrift;
}

function checkPivot(ari, THREE, fps, angle, rate) {
  const skin = ari.root.getObjectByName('Skin'), point = new THREE.Vector3();
  const feet = soleMarkers(skin,THREE);
  const frames = Math.ceil(Math.abs(angle/rate)*fps);
  const actualRate = angle*fps/frames;
  let supportTravel = 0;
  for (const foot of feet) foot.peak = 0;
  for (let frame=0;frame<=frames+fps;frame++) {
    const turning = frame>0 && frame<=frames;
    if (turning) ari.root.rotation.y += actualRate/fps;
    ari.update(1/fps,{turnRate:turning?actualRate:0});
    ari.root.updateMatrixWorld(true);
    let leastTravel = Infinity;
    for (const foot of feet) {
      skin.getVertexPosition(foot.index,point).applyMatrix4(skin.matrixWorld);
      assert.ok(point.y>=-.002,'Pivot penetrated the tile');
      if (point.y<.019 && foot.start.y<.019) {
        leastTravel = Math.min(leastTravel,Math.hypot(point.x-foot.start.x,point.z-foot.start.z));
      }
      foot.start.copy(point);
      foot.peak = Math.max(foot.peak,point.y);
    }
    if (turning) supportTravel += leastTravel;
  }
  assert.ok(supportTravel<.015,'Stationary turn dragged the support foot '+supportTravel+' m');
  assert.ok(feet.every(foot=>foot.peak>.025 && foot.peak<.085 && foot.start.y<.019),
    'Both feet must take a step and finish back on the floor');
  return supportTravel*100;
}

async function verifyMidstance(createAri, THREE) {
  const errors = [];
  for (const speed of [.2, .4, .6, 1.4]) {
    const distances = [];
    for (const fps of [30, 60, 120]) {
      const drift = measureMidstanceDrift(await createAri(), THREE, speed, fps);
      distances.push((drift * 100).toFixed(2));
      if (drift > .02) errors.push(speed + ' m/s at ' + fps + ' Hz: ' + (drift * 100).toFixed(2) + ' cm');
    }
    console.log(speed + ' m/s midstance max drift, cm at 30/60/120 Hz: ' + distances.join(' / '));
  }
  assert.deepEqual(errors, [], 'Sole drift exceeded the 2 cm gate');
}

async function verifyBraking(createAri, THREE) {
  for(const deceleration of [8.5,14]){
    let worst=0;
    for(const hz of [30,60,120])for(const side of [0,1]){
      const ari=await createAri(), skin=ari.root.getObjectByName('Skin');
      const foot=soleMarkers(skin,THREE)[side], yaw=side?-1.29:.67;
      const point=new THREE.Vector3();
      const read=()=>skin.getVertexPosition(foot.index,point).applyMatrix4(skin.matrixWorld);
      ari.root.rotation.y=yaw;
      const move=speed=>{
        ari.root.position.x+=Math.sin(yaw)*speed/hz;
        ari.root.position.z+=Math.cos(yaw)*speed/hz;
        ari.update(1/hz,{speed});ari.root.updateMatrixWorld(true);
      };
      for(let i=0;i<hz*2;i++)move(1.4);
      const phase=()=>(ari.state.phase+foot.phaseOffset)%1;
      for(let i=0;i<hz*2 && (phase()<.15 || phase()>.19);i++)move(1.4);
      assert.ok(phase()>=.15 && phase()<=.19,'Brake must begin during flat midstance');
      const planted=read().clone();
      let speed=1.4;
      for(let i=0;i<Math.ceil(hz*.45);i++){
        speed=Math.max(0,speed-deceleration/hz);move(speed);
        const p=read();
        worst=Math.max(worst,Math.hypot(p.x-planted.x,p.z-planted.z));
      }
      let lift=0;
      for(let i=0;i<hz*2;i++){
        speed=Math.min(1.4,speed+8.5/hz);move(speed);lift=Math.max(lift,read().y);
      }
      assert.ok(lift>.035 && read().distanceTo(planted)>1.8,'Foot did not release on the next walk');
    }
    assert.ok(worst<.0025,'Braking moved the supporting sole by '+worst+' m');
    console.log('Braking at '+deceleration+' m/s², worst planted-sole travel at 30/60/120 Hz: '+(worst*100).toFixed(2)+' cm');
  }
}

function verifyHandUVs(mesh) {
  const {uv, skinIndex, skinWeight} = mesh.geometry.attributes;
  const indices = mesh.geometry.index.array;
  const sideByBone = mesh.skeleton.bones.map(bone => bone.name.includes('RightHand') ? 0 : bone.name.includes('LeftHand') ? 1 : -1);
  const sideByVertex = Array.from({length:uv.count}, (_,vertex) => {
    const weight = [0,0];
    for (let j=0;j<4;j++) {
      const side=sideByBone[skinIndex.getComponent(vertex,j)];
      if (side>=0) weight[side]+=skinWeight.getComponent(vertex,j);
    }
    return weight.findIndex(w=>w>.5);
  });
  const counts=[Array(8).fill(0),Array(8).fill(0)];
  for (let t=0;t<indices.length;t+=3) {
    const tri=[indices[t],indices[t+1],indices[t+2]], side=sideByVertex[tri[0]];
    if (side<0 || !tri.every(i=>sideByVertex[i]===side)) continue;
    const x=tri.map(i=>2048*uv.getX(i)-side*512);
    const charts=tri.map((id,i)=>{
      const y=2048*uv.getY(id)-1280;
      if (y>=400) return 1+Math.floor(x[i]/256);
      return x[i]<96 ? 3+Math.floor(y/80) : 0;
    });
    assert.ok(x.every(u=>u>=0 && u<512) && charts.every(c=>c===charts[0]),'Hand triangle interpolates between charts');
    // The cylindrical strip repeats every 240 texels; a triangle crossing
    // its wrap must sample adjacent texels in one of the periodic gutters.
    assert.ok(Math.max(...x)-Math.min(...x)<120,'Hand triangle interpolates across its UV wrap');
    counts[side][charts[0]]++;
  }
  assert.ok(counts.flat().every(n=>n>0),'Missing arm, palm, dorsal hand or fingertip triangles');
}

function verifyAnatomy(ari, THREE) {
  const mesh = ari.root.getObjectByName('Skin');
  verifyHandUVs(mesh);
  const {position} = mesh.geometry.attributes;
  const {scalp, neckRange, stature} = mesh.userData.anatomy;
  const points = Array.from({length:position.count}, () => new THREE.Vector3());
  const edges = new Map(), seams = new Map(), neighbors = new Map(), index = mesh.geometry.index;
  const key = id => [position.getX(id),position.getY(id),position.getZ(id)]
    .map(m => Math.round(m*1000000)).join(',');
  const keys = points.map((_,i)=>key(i));
  const nearNeck = i => position.getY(i)>neckRange[0] && position.getY(i)<neckRange[1];
  for (let i=0;i<position.count;i++) {
    if (!nearNeck(i)) continue;
    const group=seams.get(keys[i]) || [];
    group.push(i); seams.set(keys[i],group);
  }
  for (let t=0;t<index.count;t+=3) {
    for (let k=0;k<3;k++) {
      const a=index.getX(t+k), b=index.getX(t+(k+1)%3);
      if (!neighbors.has(keys[a])) neighbors.set(keys[a],new Set());
      neighbors.get(keys[a]).add(keys[b]);
      const edge=[keys[a],keys[b]].sort().join('|');
      edges.set(edge,(edges.get(edge)||0)+1);
    }
  }
  assert.equal(new Set(index.array).size,position.count,'Skin contains unused vertices');
  assert.ok(seams.size>100,'Missing neck surface');
  assert.ok([...edges.values()].every(n=>n===2),'Open or overlapping anatomical edge');
  const reached=new Set([keys[scalp]]), queue=[keys[scalp]];
  for (let i=0;i<queue.length;i++) for (const next of neighbors.get(queue[i])) {
    if (!reached.has(next)) { reached.add(next); queue.push(next); }
  }
  assert.equal(reached.size,neighbors.size,'Anatomical surfaces disconnected from the scalp');
  let neutralHeight;
  for(const pose of [{},{reach:1,reachTarget:new THREE.Vector3(.48,1.61,.46)},
          {reach:1,reachTarget:new THREE.Vector3(-.48,1.61,.46)}, {seated:1,seatHeight:.48,riseLoad:1,plantForSeat:true},
          {reach:1,reachTarget:new THREE.Vector3(.23,.08,.35)}]){
    for(let i=0;i<90;i++)ari.update(1/60,pose);
    ari.root.updateMatrixWorld(true);
    for(let i=0;i<points.length;i++)mesh.getVertexPosition(i,points[i]).applyMatrix4(mesh.matrixWorld);
    for(const ids of seams.values()) for(const id of ids)
      assert.ok(points[id].distanceTo(points[ids[0]])<.00005,'UV seam separated under load');
    if (!pose.seated && !pose.reach) {
      neutralHeight=points[scalp].y-points.reduce((lowest,p)=>Math.min(lowest,p.y),Infinity);
      assert.ok(Math.abs(neutralHeight-1.7272)<.003,'Neutral sole-to-scalp height '+neutralHeight);
      assert.ok(Math.abs(stature-1.7272)<1e-6);
    }
  }
  console.log('Neutral sole to scalp: '+(neutralHeight*100).toFixed(2)+' cm. Continuous closed skin and animated neck seams verified.');
}

function verifyShoulderSilhouette(ari, THREE) {
  // Upper-sleeve widths on the supplied 1672 × 941 standing portrait.
  // Register centimetres per pixel with the eye and floor in the same image.
  ari.reset();
  ari.root.updateMatrixWorld(true);
  const mmPerPixel=(ari.getEyePosition(new THREE.Vector3()).y-.001)*1000/(868-189);
  const lines=[[290,191],[295,196],[300,200],[305,204],[310,205],[315,205],[320,207]]
    .map(([row,width])=>({y:.001+(868-row)*mmPerPixel/1000,width:width*mmPerPixel,min:Infinity,max:-Infinity}));
  for(const name of ['Cotton_Tee','Sleeve_and_Hem','Crew_Neck']){
    const mesh=ari.root.getObjectByName(name);
    const index=mesh.geometry.index.array;
    const points=Array.from({length:mesh.geometry.attributes.position.count},(_,i)=>
      mesh.getVertexPosition(i,new THREE.Vector3()).applyMatrix4(mesh.matrixWorld));
    for(let i=0;i<index.length;i+=3)for(let k=0;k<3;k++){
      const a=points[index[i+k]],b=points[index[i+(k+1)%3]];
      for(const cut of lines){
        if((a.y<cut.y)===(b.y<cut.y))continue;
        const x=a.x+(b.x-a.x)*(cut.y-a.y)/(b.y-a.y);
        cut.min=Math.min(cut.min,x);cut.max=Math.max(cut.max,x);
      }
    }
  }
  const rms=Math.sqrt(lines.reduce((sum,cut)=>sum+((cut.max-cut.min)*1000-cut.width)**2,0)/lines.length);
  assert.ok(rms<10,'Standing shirt exceeds 10 mm RMS against the registered shoulder widths');
  console.log('Standing shoulder silhouette across seven sleeve rows: '+rms.toFixed(2)+' mm RMS.');
}

function verifyGrip(ari, THREE, measureTumblerGrip) {
  const skin=ari.root.getObjectByName('Skin');
  const center=new THREE.Vector3(), rotation=new THREE.Quaternion();
  let penetration=0, padError=0, opposition=180;
  for (const hz of [30,60,120]){
    ari.reset();
    ari.root.position.set(1.2,.08,-.7);
    ari.root.rotation.y=.92;
    for(let i=0;i<hz*2;i++)ari.update(1/hz,{holding:true});
    for(const sip of [0,.3,.66,.84,1,.5,0]){
      ari.update(1/hz,{holding:true,sip});
      ari.root.updateMatrixWorld(true);
      ari.getCupPose(center,rotation);
      const contact=measureTumblerGrip(skin,center,rotation);
      penetration=Math.max(penetration,contact.penetrationMm);
      padError=Math.max(padError,contact.padErrorMm);
      opposition=Math.min(opposition,contact.oppositionDeg);
    }
  }
  assert.ok(padError<1.5 && penetration<1.5,'Finger/tumbler contact exceeded 1.5 mm');
  assert.ok(opposition>110,'Thumb did not oppose the fingers');
  console.log('Tumbler pad error '+padError.toFixed(2)+' mm, deepest vertex '+penetration.toFixed(2)+' mm, minimum thumb opposition '+opposition.toFixed(1)+' degrees.');
}

function verifyFingerWidths(ari,T,{fingerSections,measureFingerSections}){
  const skin=ari.root.getObjectByName('Skin');
  const sections=fingerSections(skin).filter(s=>s.name.startsWith('Right'));
  assert.ok(sections.length===5 && sections.every(s=>s.pairs.length),'Incomplete finger cross sections');
  const digits=skin.skeleton.bones.filter(b=>/Hand(Thumb|Index|Middle|Ring|Pinky)/.test(b.name));
  const rest=digits.map(b=>({position:b.position.clone(),scale:b.scale.clone()}));
  const grip={grasp:'tumbler',sockets:[new T.Vector3()],frame:new T.Quaternion(),position:new T.Vector3(-.23,.91,.32),rotation:new T.Quaternion(),amount:0,closure:0};
  let thumb=0,worst=0;
  for(const hz of [30,60,120]){
    ari.reset();
    for(let i=0;i<=4*hz;i++){
      const t=i/hz,holding=t>=.9&&t<3.25;
      grip.amount=T.MathUtils.smoothstep(t,.08,.51);
      grip.closure=T.MathUtils.smoothstep(t,.41,.72);
      const sip=T.MathUtils.smoothstep(t,1.15,1.75)*(1-T.MathUtils.smoothstep(t,2.40,3.05));
      ari.update(1/hz,{objectGrip:t<.9?grip:null,holding,sip});ari.root.updateMatrixWorld(true);
      for(const f of measureFingerSections(skin,sections)){
        const error=100*Math.max(1-f.min,f.max-1);
        if(f.name.endsWith('Thumb'))thumb=Math.max(thumb,error);
        worst=Math.max(worst,error);
      }
      digits.forEach((b,j)=>{assert.ok(b.position.distanceTo(rest[j].position)<1e-7 && b.scale.distanceTo(rest[j].scale)<1e-7,'Finger rest length or scale changed on '+b.name);});
    }
  }
  assert.ok(thumb<2 && worst<6,'Finger shaft changed size through approach, hold, sip or release: '+[thumb,worst]);
  console.log('Finger shaft width change across approach, closure, sip and release: thumb '+thumb.toFixed(2)+'%, all five digits at most '+worst.toFixed(2)+'%. Digit lengths and scales fixed.');
}

function verifySip(ari, THREE, {wristRings,measureWristRings,handGeometry}) {
  const face = ari.root.getObjectByName('Skin');
  const bones = ari.root.getObjectByName('Skin').skeleton.bones;
  const shoulder = bones.find(bone => bone.name.endsWith('RightArm'));
  const elbow = bones.find(bone => bone.name.endsWith('RightForeArm'));
  const shoulderPoint = new THREE.Vector3(), elbowPoint = new THREE.Vector3();
  const center = new THREE.Vector3(), lip = new THREE.Vector3(), tilt = new THREE.Quaternion();
  const up = new THREE.Vector3(0,1,0), axis = new THREE.Vector3();
  const wrist=wristRings(face).filter(r=>r.name==='RightWrist');
  let maxGap=0,minWrist=100,maxWristBend=0;
  for (const fps of [30,60,120]) {
    ari.root.position.set(2.4,.08,-1.3);
    ari.root.rotation.y += .87;
    for (let frame=0; frame<=fps*3; frame++) {
      const t = frame/fps;
      const sip = THREE.MathUtils.smoothstep(t,0,1)*(1-THREE.MathUtils.smoothstep(t,2,3));
      ari.update(1/fps,{holding:true,sip});
      ari.root.updateMatrixWorld(true);
      ari.getCupPose(center,tilt);
      const angle = axis.copy(up).applyQuaternion(tilt).angleTo(up);
      ari.root.worldToLocal(shoulder.getWorldPosition(shoulderPoint));
      ari.root.worldToLocal(elbow.getWorldPosition(elbowPoint));
      assert.ok(shoulderPoint.y-elbowPoint.y>.055,'Drinking elbow rose to shoulder height');
      if (t>=1 && t<=2) {
        // Measure the actual skinned lower lip in the cup's local frame.
        face.getVertexPosition(face.userData.anatomy.lowerLip,lip).applyMatrix4(face.matrixWorld);
        lip.sub(center).applyQuaternion(tilt.invert());
        const gap = Math.hypot(lip.y-.059,Math.hypot(lip.x,lip.z)-.038);
        maxGap = Math.max(maxGap,gap);
        assert.ok(angle>.55 && angle<.83,'Tumbler tipping angle at lip');
        assert.ok(elbowPoint.z-shoulderPoint.z>.15,'Drinking elbow folded behind the shoulder');
        if(frame%4===0){
          minWrist=Math.min(minWrist,measureWristRings(face,wrist)[0].minPct);
          maxWristBend=Math.max(maxWristBend,handGeometry(face,'Right').wristAngle);
        }
      }
      if (frame===fps*3) {
        assert.ok(angle < .001,'Finished sip left the tumbler tilted');
        assert.ok(Math.abs(center.distanceTo(ari.getHandPosition(lip))-.0572)<.002,'Finished sip lost the fitted palm offset');
      }
    }
  }
  assert.ok(maxGap<.006,'Drinking rim missed the fitted lip by '+maxGap.toFixed(4)+' m');
  console.log('Full sip wrist contour '+minWrist.toFixed(2)+'% of bind, bend '+maxWristBend.toFixed(2)+' degrees.');
  assert.ok(minWrist>83&&maxWristBend<43,'The wrist folded at lip contact');
  console.log('Sip contact at 30/60/120 Hz: maximum lower-lip to rim gap '+(maxGap*100).toFixed(2)+' cm; returned upright.');
}

async function verify() {
  const THREE = await import('three');
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  globalThis.self = globalThis;
  globalThis.createImageBitmap = async () => ({ width: 1, height: 1 });
  GLTFLoader.prototype.loadAsync = function (url) {
    const file = readFileSync(new URL(url));
    return this.parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), '');
  };
  THREE.TextureLoader.prototype.loadAsync = async () => new THREE.Texture();
  const { createAri, measureTumblerGrip } = await import(new URL('character/ari.js', base).href);
  const point = new THREE.Vector3();
  await verifyMidstance(createAri, THREE);
  await verifyBraking(createAri,THREE);
  const player = await createAri();
  const authored = await new GLTFLoader().loadAsync(new URL('character/ari.glb', base).href);
  authored.scene.traverse(mesh => {
    if (!mesh.isSkinnedMesh) return;
    const runtime = player.root.getObjectByName(mesh.name);
    assert.deepEqual(runtime.geometry.attributes.position.array, mesh.geometry.attributes.position.array,
      mesh.name+' changed authored bind positions at load time');
  });
  verifyAnatomy(player,THREE);
  verifyShoulderSilhouette(player,THREE);
  for (const fps of [30,60,120]) {
    const distances=[];
    for (const [angle,rate] of [[Math.PI/2,1.88],[-Math.PI,-1.88],[Math.PI,5.5]]) {
      distances.push(checkPivot(await createAri(),THREE,fps,angle,rate).toFixed(2));
    }
    console.log('Stationary +90/−180/fast +180 at '+fps+' Hz, cumulative support-foot travel in cm: '+distances.join(' / '));
  }
  const gripMeasures=await import(new URL('character/grip-measure.mjs',base).href);
  verifySip(await createAri(),THREE,gripMeasures);
  verifyGrip(await createAri(),THREE,measureTumblerGrip);
  verifyFingerWidths(await createAri(),THREE,gripMeasures);

  for (const speed of [.6, 1.4, 2.2, 2.5]) {
    const ari = await createAri(), skin = ari.root.getObjectByName('Skin');
    assert.equal(skin.skeleton.bones.length, 52);
    const feet = [];
    let flightFrames=0;
    const position = skin.geometry.attributes.position;
    for (let j=0; j<position.count; j++) if (position.getY(j)<.08) feet.push(j);
    for (let frame=0; frame<140; frame++) {
      ari.root.position.z += speed/60;
      ari.update(1/60, {speed});
      if (frame<35) continue;
      ari.root.updateMatrixWorld(true);
      let lowest = Infinity;
      for (const i of feet) {
        skin.getVertexPosition(i,point).applyMatrix4(skin.matrixWorld);
        lowest = Math.min(lowest,point.y);
      }
      assert.ok(lowest>=-.001, 'Bare sole penetrated the floor at '+speed+' m/s: '+lowest);
      const stepPhase=ari.state.phase%.5;
      if(speed<=1.4 || (stepPhase>.08 && stepPhase<.32)){
        assert.ok(lowest<.004, 'Loaded sole lost the floor at '+speed+' m/s: '+lowest);
      }else{
        assert.ok(lowest<.075,'Excessive flight height at '+speed+' m/s: '+lowest);
        if(lowest>.005)flightFrames++;
      }
    }
    if(speed===2.5)assert.ok(flightFrames>=4,'Jog never enters flight');
  }

  const ari = await createAri();
  ari.root.position.set(3,0,-3);
  ari.root.rotation.y = Math.PI/2;
  const target = new THREE.Vector3(3.48,.10,-2.80);
  for (let frame=0; frame<120; frame++) ari.update(1/60,{reach:1,reachTarget:target});
  assert.ok(ari.getHandPosition(point).distanceTo(target) < .02, 'Palm missed the floor-level object');
  const skin = ari.root.getObjectByName('Skin'), pants = ari.root.getObjectByName('Cotton_Trousers');
  const original = skin.geometry.attributes.position;
  for (const seatHeight of [.48,.56]) {
    for (let frame=0;frame<120;frame++) ari.update(1/60,{seated:true,seatHeight});
    ari.root.updateMatrixWorld(true);
    let seat=Infinity;
    const soles=[Infinity,Infinity];
    for(let i=0;i<pants.geometry.attributes.position.count;i++){
      pants.getVertexPosition(i,point).applyMatrix4(pants.matrixWorld);
      ari.root.worldToLocal(point);
      if(Math.abs(point.x)<.13 && point.z>-.21 && point.z<.02)seat=Math.min(seat,point.y);
    }
    for(let i=0;i<original.count;i++){
      if(original.getY(i)>=.075)continue;
      skin.getVertexPosition(i,point).applyMatrix4(skin.matrixWorld);
      const side=Number(original.getX(i)>0);
      soles[side]=Math.min(soles[side],point.y);
    }
    assert.ok(seat>seatHeight-.04 && seat<seatHeight+.01,'Clothing missed seat at '+seatHeight+' m, contact '+seat);
    assert.ok(soles.every(y=>y>=-.001&&y<.004),'Seated soles lost floor contact: '+soles);
    console.log('Seat '+seatHeight+' m, sole heights in mm: '+soles.map(y=>(y*1000).toFixed(1)).join(' / '));
  }
  console.log('Passed purchased rig, sole contact at three speeds, rotated floor pickup, and seated contact.');
}
verify().catch(err => { console.error(err); process.exitCode = 1; });
