// Exercise the fitted skin and the same forearm solver used for a prop.
import assert from 'node:assert/strict';
import {T} from './local-game.mjs';
const {createAri,continuousTwist}=await import('../character/ari.js');
const {sustainedSupport}=await import('../character/grip-measure.mjs');
const {fingerClosure}=await import('../character/hand-poses.mjs');
const {household}=await import('../world/household.mjs');
const ari=await createAri(),skin=ari.root.getObjectByName('Skin');
const {geometry,skeleton}=skin, {position,skinIndex}=geometry.attributes;
const names=skeleton.bones.map(b=>b.name.replace(/^mixamorig:?/,''));
const deg=T.MathUtils.degToRad, back=new T.Vector3(), temp=new T.Vector3();
const bone=name=>skeleton.bones[names.indexOf(name)];
const bindPoint=name=>new T.Vector3().setFromMatrixPosition(skeleton.boneInverses[names.indexOf(name)].clone().invert());
const digits=['Index','Middle','Ring','Pinky'];

function handSurface(side) {
  const name=side+'Hand', wrist=bindPoint(name);
  const forward=bindPoint(name+'Middle1').sub(wrist).normalize();
  const across=bindPoint(name+'Index1').sub(bindPoint(name+'Pinky1')).projectOnPlane(forward).normalize();
  const palmar=across.cross(forward).multiplyScalar(side==='Right'?1:-1);
  const local=palmar.clone().transformDirection(skeleton.boneInverses[names.indexOf(name)]);
  const ids=Array.from({length:position.count},(_,i)=>names[skinIndex.getX(i)]);
  const group=suffix=>ids.flatMap((n,i)=>n===name+suffix?[i]:[]);
  const pads={};
  for(const digit of [...digits,'Thumb']){
    const tip=bindPoint(name+digit+'3'), along=tip.clone().sub(bindPoint(name+digit+'2')).normalize();
    const rows=group(digit+'3').map(i=>({i,along:temp.fromBufferAttribute(position,i).sub(tip).dot(along)}));
    rows.sort((a,b)=>a.along-b.along);
    pads[digit]=rows.slice(Math.floor(rows.length*.4)).map(r=>r.i);
  }
  function triangles(include){
    const faces=[];
    for(let i=0;i<geometry.index.count;i+=3){
      const face=[0,1,2].map(j=>geometry.index.getX(i+j));
      if(face.every(v=>include(ids[v])))faces.push(face);
    }
    return faces;
  }
  const palm=triangles(n=>n===name);
  const knuckles=triangles(n=>n.startsWith(name+'Index')||n.startsWith(name+'Middle'));
  return ()=>{
    ari.root.updateMatrixWorld(true);
    const vertices=new Map();
    function posed(i){
      if(!vertices.has(i))vertices.set(i,skin.getVertexPosition(i,new T.Vector3()).applyMatrix4(skin.matrixWorld));
      return vertices.get(i);
    }
    const normal=local.clone().applyQuaternion(bone(name).getWorldQuaternion(new T.Quaternion()));
    const eye=new T.Ray(),hit=new T.Vector3(),nearest=new T.Vector3();
    // Cast from outside towards the palm. A tip behind the first skin surface
    // has a negative gap, even when it is quite close to the reverse surface.
    function clearance(indices,faces){
      const tris=faces.map(([a,b,c])=>new T.Triangle(posed(a),posed(b),posed(c)));
      let signed=Infinity, distance=Infinity;
      for(const i of indices){
        const p=posed(i);
        eye.set(back.copy(p).addScaledVector(normal,.16),temp.copy(normal).negate());
        for(const tri of tris){
          distance=Math.min(distance,tri.closestPointToPoint(p,nearest).distanceTo(p));
          if(eye.intersectTriangle(tri.a,tri.b,tri.c,false,hit))
            signed=Math.min(signed,normal.dot(nearest.copy(p).sub(hit)));
        }
      }
      return {distance:distance*1000,signed:signed*1000};
    }
    return {fingers:digits.map(d=>clearance(pads[d],palm)),thumb:clearance(pads.Thumb,knuckles)};
  };
}

const frame=(side,closure,turn,dt=1/60)=>ari.update(dt,{handStudy:{side,closure,turn}});
for(const side of ['Right','Left']){
  const measure=handSurface(side);
  ari.reset();frame(side,0,0);
  const open=measure();
  for(let i=1;i<=60;i++){
    frame(side,i/60,0);
    if(i%6===0){
      const sample=measure();
      assert.ok(sample.fingers.every(p=>p.signed>-.8) && sample.thumb.signed>-.8,
        side+' hand penetrated itself during closure');
    }
  }
  const closed=measure();
  for(let i=59;i>=0;i--)frame(side,i/60,0);
  const reopened=measure();
  console.log(side+' closed pad-to-palm gaps (mm)',closed.fingers.map(x=>+x.signed.toFixed(2)),'external thumb gap',+closed.thumb.distance.toFixed(2));
  for(let i=0;i<digits.length;i++){
    assert.ok(open.fingers[i].distance>20,'Open '+digits[i]+' should clear the palm');
    assert.ok(Math.abs(open.fingers[i].distance-reopened.fingers[i].distance)<.01,'Reopening should restore the original spread');
    assert.ok(closed.fingers[i].signed>-.8 && closed.fingers[i].signed<3,'Closed '+side+' '+digits[i]+' pad should meet the palmar surface');
  }
  assert.ok(closed.thumb.distance<4 && closed.thumb.signed>-.8,'Thumb must lie across the outside of the flexed digits');
}

for(const side of ['Right','Left']){
  for(const cadence of [[1/30],[1/60],[1/120],[1/120,1/40,1/72,1/30]]){
    ari.reset();let previous=null,previousTurn=0,largestReversal=0,largestResidual=0,largestCreaseError=0,t=0,i=0;
    while(t<6){
      const dt=cadence[i++%cadence.length];
      t=Math.min(6,t+dt);
      // Cross the representation seam slowly in both directions. This is
      // a solver stress input, beyond the inspection slider's ordinary range.
      const turn=deg(205)*Math.min(t/3,(6-t)/3);
      frame(side,.65,turn,dt);
      const pose=ari.measureJoints().sides[side==='Right'?0:1];
      const roll=continuousTwist(deg(pose.forearmTwist),previous);
      if(previous!==null && Math.abs(turn-deg(180))<deg(13)){
        largestReversal=Math.max(largestReversal,-(roll-previous)*Math.sign(turn-previousTurn)/dt);
      }
      largestResidual=Math.max(largestResidual,Math.abs(pose.wristTwist));
      largestCreaseError=Math.max(largestCreaseError,pose.elbowPlaneError);
      previous=roll;previousTurn=turn;
    }
    console.log(side,cadence.length===1?(1/cadence[0])+' Hz':'variable','peak wrist twist',largestResidual,'degrees');
    assert.ok(largestReversal<.1 && largestResidual<11 && largestCreaseError<1,'Forearm reversed or wrist took the half-turn');
  }
}
assert.ok(fingerClosure('ladle',1,0,.38)>fingerClosure('ladle',3,0,.38));
assert.ok(fingerClosure('ladle',3,0,.38)>fingerClosure('ladle',4,0,.38));
assert.ok(fingerClosure('fist',0,0,.28)===0 && fingerClosure('fist',4,0,.28)>0);
const attempt={time:0};
for(const [time,contact,expected] of [[0,true,false],[.024,true,false],[.025,false,false],[.035,true,false],[.055,true,false],[.070,true,true]]){
  attempt.time=time;assert.equal(sustainedSupport(attempt,contact),expected,'Interrupted pad contact must start over');
}

// Keep the socket pose fixed while opening the fingers or moving one handle.
// Each case would pass a wrist-position-only attachment check.
for(const id of ['ladle','remote','box']){
  const spec=household[id],grip={grasp:spec.grasp,sockets:spec.sockets.map(v=>new T.Vector3(...v)),
    frame:new T.Quaternion(...spec.frame),amount:1,closure:1,position:new T.Vector3(...spec.carry),
    rotation:new T.Quaternion().setFromEuler(new T.Euler(...(spec.carryEuler??[0,0,0]),'YXZ'))};
  ari.reset();
  for(let i=0;i<90;i++)ari.update(1/60,{objectGrip:grip});
  const center=new T.Vector3(),rotation=new T.Quaternion();
  ari.getObjectPose(grip,center,rotation);
  const supported=sockets=>ari.hasGripSupport(id,center,rotation,sockets,grip.frame);
  assert.ok(supported(grip.sockets),id+' closed hand must support the actual prop');
  if(id==='box'){
    const wrong=[grip.sockets[0],grip.sockets[1].clone().add(new T.Vector3(0,.09,0))];
    assert.equal(supported(wrong),false,'Box needs contact at its left handle too');
  }
  grip.closure=0;ari.update(1/60,{objectGrip:grip});
  assert.equal(supported(grip.sockets),false,id+' cannot attach to an open hand');
}
