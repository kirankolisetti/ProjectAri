import assert from 'node:assert/strict';
import {T} from './local-game.mjs';

// Track the same joints across whole interactions, including frames when no
// object is attached. A correct pad contact alone can hide a stretched finger.
export function trackHandLengths(actor) {
  const skin=actor.getObjectByName('Skin');
  const bones=skin.skeleton.bones;
  const segments=bones.flatMap((tip,i)=>{
    if(!/Hand(Thumb|Index|Middle|Ring|Pinky)[23]$/.test(tip.name))return [];
    const j=bones.indexOf(tip.parent);
    const bindPoint=k=>new T.Vector3().setFromMatrixPosition(skin.skeleton.boneInverses[k].clone().invert());
    return [{tip,base:tip.parent,length:bindPoint(i).distanceTo(bindPoint(j))}];
  });
  assert.equal(segments.length,20);
  const a=new T.Vector3(),b=new T.Vector3(),phases=new Set();
  let lastItem=null,releaseUntil=0,maxDelta=0;
  return {
    sample(qa,now){
      const state=qa.snapshot(),reach=qa.itemReach();
      if(!state.item && lastItem)releaseUntil=now+260;
      const phase=state.item?(state.usingItem?'use':'carry'):reach?'approach':now<releaseUntil?'release':'idle';
      phases.add(phase);lastItem=state.item;
      for(const {tip,base,length} of segments){
        base.getWorldPosition(a);tip.getWorldPosition(b);
        maxDelta=Math.max(maxDelta,Math.abs(a.distanceTo(b)-length));
      }
    },
    verify(){
      assert.deepEqual([...phases].sort(),['approach','carry','idle','release','use']);
      assert.ok(maxDelta<.0001,'Finger joint spacing changed by '+(maxDelta*1000)+' mm');
      return {fingerSegments:segments.length,phases:[...phases].sort(),maxLengthChangeMm:+(maxDelta*1000).toFixed(5)};
    }
  };
}

// Check the actual clipped mug body around the bucket rim. The hook itself is
// meant to straddle the rim and is a separate mesh.
export function dipperClearance(scene) {
  const pail=scene.getObjectByName('bath bucket');
  pail.updateMatrixWorld(true);
  const tub=pail.getObjectByName('Moulded bucket');
  const dipper=pail.getObjectByName('Clipped bath mug').children.find(m=>m.geometry?.type==='LatheGeometry');
  const p=new T.Vector3(),from=new T.Vector3(),to=new T.Vector3();
  const localToBucket=pail.matrixWorld.clone().invert().multiply(dipper.matrixWorld);
  const rim=tub.geometry.parameters.points.filter(v=>v.y>=.118);
  const lo=Math.min(...rim.map(v=>v.y)),hi=Math.max(...rim.map(v=>v.y)),radius=Math.max(...rim.map(v=>v.x));
  const g=dipper.geometry,positions=g.attributes.position,index=g.index;
  let clearance=Infinity,samples=0;
  for(let t=0;t<index.count;t+=3)for(let k=0;k<3;k++){
    from.fromBufferAttribute(positions,index.getX(t+k)).applyMatrix4(localToBucket);
    to.fromBufferAttribute(positions,index.getX(t+(k+1)%3)).applyMatrix4(localToBucket);
    for(const y of [lo,(lo+hi)/2,hi]){
      if((from.y<y)===(to.y<y))continue;
      p.lerpVectors(from,to,(y-from.y)/(to.y-from.y));
      clearance=Math.min(clearance,Math.hypot(p.x,p.z)-radius);samples++;
    }
  }
  assert.ok(samples>0&&clearance>.002,'Dipper wall to bucket lip clearance was '+(clearance*1000)+' mm');
  return {rimSamples:samples,minRadialClearanceMm:+(1000*clearance).toFixed(2)};
}
