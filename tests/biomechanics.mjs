import assert from 'node:assert/strict';
import {T,bootLocalGame} from './local-game.mjs';

await bootLocalGame();
const {createAri}=await import('../character/ari.js');
const point=new T.Vector3(),radToDeg=T.MathUtils.radToDeg;
const plantar=[[13984,13618,14384],[15281,14912,15680]];
const sides=['Right','Left'];
const round=x=>+x.toFixed(3);
const results=[];
for(const rate of [30,60,120,'variable']){
  const actor=await createAri(), skin=actor.root.getObjectByName('Skin');
  const bones=Object.fromEntries(skin.skeleton.bones.map(b=>[b.name.replace(/^mixamorig:?/,''),b]));
  const neutral=Object.fromEntries(Object.entries(bones).map(([name,b])=>[name,b.quaternion.clone()]));
  const segmentLengths=Object.values(bones).filter(b=>b.parent.isBone).map(b=>[b,b.position.length(),b.scale.clone()]);
  const deflection=name=>radToDeg(bones[name].quaternion.angleTo(neutral[name]));
  const sole=(foot,landmark)=>skin.getVertexPosition(plantar[foot][landmark],point).applyMatrix4(skin.matrixWorld);
  let frame=0,lengthError=0,slip=0,peakHeel=0,clearance=Infinity;
  const anchor=[null,null],toePeak=[0,0],contacts=[0,0];
  function step(dt,options){
    actor.update(dt,options);
    for(const [bone,meters,scale] of segmentLengths){
      lengthError=Math.max(lengthError,Math.abs(meters-bone.position.length()));
      assert.ok(bone.scale.distanceToSquared(scale)<1e-12,'Joint scale changed on '+bone.name);
    }
  }
  const next=()=>rate==='variable'?[1/28,1/60,1/35,1/112,1/45,1/78][frame++%6]:1/rate;
  for(let t=0;t<4;){
    const dt=next();t+=dt;actor.root.position.z+=1.4*dt;step(dt,{speed:1.4});
    if(t<.7)continue;
    for(const [i,side] of sides.entries()){
      const phase=(actor.state.phase+i*.5)%1;
      if(phase>=.12 && phase<=.40){
        const p=sole(i,1);
        if(!anchor[i]){anchor[i]=p.clone();contacts[i]++;}
        slip=Math.max(slip,Math.hypot(p.x-anchor[i].x,p.z-anchor[i].z));
      }else anchor[i]=null;
      if(phase>.52 && phase<.59){
        toePeak[i]=Math.max(toePeak[i],deflection(side+'ToeBase'));
        const heel=sole(i,0).y,ball=sole(i,1).y;peakHeel=Math.max(peakHeel,heel-ball);
      }
      if(phase>.74&&phase<.85)clearance=Math.min(clearance,sole(i,2).y);
    }
  }
  actor.root.position.set(0,0,0);actor.reset();
  const target=new T.Vector3(-.075,.092,.332);
  for(let t=0;t<1.5;){const dt=next();t+=dt;step(dt,{reach:1,reachTarget:target});}
  const hinge=Object.fromEntries(['Spine','Spine1','Spine2','Neck','Head','RightShoulder'].map(n=>[n,round(deflection(n))]));
  results.push({rate,flatSupports:contacts,ballSlipMm:round(slip*1000),terminalToeDeg:toePeak.map(round),
    heelAboveBallMm:round(peakHeel*1000),midSwingToeClearanceMm:round(clearance*1000),
    hingeDeg:hinge,maxSegmentLengthChangeMm:round(lengthError*1000)});
}
console.log(JSON.stringify(results));
for(const r of results){
  assert.ok(r.flatSupports.every(n=>n>=3) && r.ballSlipMm<2,'Unstable flat support at '+r.rate);
  assert.ok(r.terminalToeDeg.every(a=>a>12 && a<24) && r.heelAboveBallMm>28 && r.midSwingToeClearanceMm>35,'Missing push-off or toe clearance at '+r.rate);
  assert.ok(r.hingeDeg.Spine1>4 && r.hingeDeg.Spine2>4 && r.hingeDeg.Neck<40 && r.hingeDeg.RightShoulder>5,'Reach concentrated in one joint at '+r.rate);
  assert.equal(r.maxSegmentLengthChangeMm,0,'A limb changed length');
}
