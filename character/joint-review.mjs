import * as THREE from 'three';

// Diagnostic only. Each joint is compared to its own bind pose with its
// parent's motion removed. Express the resulting rotation vector in Ari's
// bind axes (+X left, +Y up, +Z forward), including on mirrored digit chains.
export function createJointSampler(root, skin, rest) {
  const joints=skin.skeleton.bones.map(bone=>{
    const bind=rest.get(bone);
    const parentBind=bind.rotation.clone().multiply(bind.local.clone().invert()).normalize();
    return {name:bone.name.replace(/^mixamorig:?/,''),bone,parentBind,
      inverseParent:parentBind.clone().invert(),inverseLocal:bind.local.clone().invert()};
  });
  const q=new THREE.Quaternion(),p=new THREE.Vector3(),inverse=new THREE.Matrix4();
  const elbowFrames=['Right','Left'].map(side=>{
    const bone=suffix=>joints.find(j=>j.name===side+suffix).bone;
    const arm=bone('Arm'),elbow=bone('ForeArm'),hand=bone('Hand');
    const bindBend=rest.get(hand).position.clone().sub(rest.get(elbow).position)
      .applyQuaternion(rest.get(arm).rotation.clone().invert());
    const inverseForearm=rest.get(elbow).rotation.clone().invert();
    const foreAxis=rest.get(hand).position.clone().sub(rest.get(elbow).position).normalize();
    const radial=rest.get(bone('HandIndex1')).position.clone().sub(rest.get(bone('HandPinky1')).position)
      .projectOnPlane(foreAxis).normalize().applyQuaternion(inverseForearm);
    const upperLocalAxis=foreAxis.clone().applyQuaternion(rest.get(arm).rotation.clone().invert());
    foreAxis.applyQuaternion(inverseForearm);
    const palm=radial.clone().cross(foreAxis).multiplyScalar(side==='Right'?1:-1);
    return {arm,elbow,hand,bindBend,foreAxis,radial,palm,upperLocalAxis,
      wristBindInverse:rest.get(hand).local.clone().invert(),elbowBindInverse:rest.get(elbow).local.clone().invert()};
  });
  const deg=THREE.MathUtils.radToDeg;
  const round=v=>Number(v.toFixed(3));
  function axialDegrees(rotation,axis){
    const angle=2*Math.atan2(rotation.x*axis.x+rotation.y*axis.y+rotation.z*axis.z,rotation.w);
    return round(deg(Math.atan2(Math.sin(angle),Math.cos(angle))));
  }
  return ()=>{
    root.updateWorldMatrix(true,true);
    inverse.copy(root.matrixWorld).invert();
    const rotations={},points={};
    for(const {name,bone,parentBind,inverseLocal,inverseParent} of joints){
      q.copy(parentBind).multiply(bone.quaternion).multiply(inverseLocal).multiply(inverseParent).normalize();
      if(q.w<0)q.set(-q.x,-q.y,-q.z,-q.w);
      const sin=Math.hypot(q.x,q.y,q.z);
      const factor=sin>1e-10?deg(2*Math.atan2(sin,q.w))/sin:0;
      rotations[name]=[q.x,q.y,q.z].map(x=>round(x*factor));
      points[name]=bone.getWorldPosition(p).applyMatrix4(inverse).toArray();
    }
    const tilt=(a,b)=>deg(Math.atan2(b[2]-a[2],a[1]-b[1]));
    const fold=(a,b,c)=>{
      const u=new THREE.Vector3().fromArray(b).sub(new THREE.Vector3().fromArray(a));
      const v=new THREE.Vector3().fromArray(c).sub(new THREE.Vector3().fromArray(b));
      return deg(u.angleTo(v));
    };
    const sides=['Right','Left'].map((side,i)=>{
      const bone=n=>points[side+n];
      const [thigh,knee,ankle]=['UpLeg','Leg','Foot'].map(bone);
      const [shoulder,elbow,hand]=['Arm','ForeArm','Hand'].map(bone);
      const upperArmTilt=deg(Math.atan2(Math.hypot(elbow[0]-shoulder[0],elbow[2]-shoulder[2]),shoulder[1]-elbow[1]));
      // Angle between the rig's elbow crease and the actual bend plane.
      const frame=elbowFrames[i],axis=new THREE.Vector3().fromArray(elbow).sub(new THREE.Vector3().fromArray(shoulder)).normalize();
      const posed=new THREE.Vector3().fromArray(hand).sub(new THREE.Vector3().fromArray(elbow)).projectOnPlane(axis);
      const crease=frame.bindBend.clone().applyQuaternion(frame.arm.getWorldQuaternion(q))
        .transformDirection(inverse).projectOnPlane(axis);
      const elbowPlaneError=round(deg(crease.angleTo(posed)));
      // Relative to bind, flexion is positive towards the palm, deviation
      // towards the thumb. Axial turns use the elbow-to-wrist right-hand rule.
      q.copy(frame.hand.quaternion).multiply(frame.wristBindInverse);
      const swung=p.copy(frame.foreAxis).applyQuaternion(q);
      const forward=swung.dot(frame.foreAxis),palmar=swung.dot(frame.palm);
      const wristFlexion=round(deg(Math.atan2(palmar,forward)));
      const wristDeviation=round(deg(Math.atan2(swung.dot(frame.radial),Math.hypot(forward,palmar))));
      const wristTwist=axialDegrees(q,frame.foreAxis);
      const forearmTwist=axialDegrees(q.copy(frame.elbow.quaternion).multiply(frame.elbowBindInverse),frame.upperLocalAxis);
      const thumbSideRiseMm=round(1000*(bone('HandIndex1')[1]-bone('HandPinky1')[1]));
      const [heel,ball,toe]=(i?[15281,14912,15680]:[13984,13618,14384]).map(index=>
        skin.getVertexPosition(index,p).applyMatrix4(skin.matrixWorld).applyMatrix4(inverse).toArray());
      const thighForward=tilt(thigh,knee),shinForward=tilt(knee,ankle);
      const solePitch=deg(Math.atan2(ball[1]-heel[1],ball[2]-heel[2]));
      return {thighForward:round(thighForward),kneeFlex:round(thighForward-shinForward),
        ankleDorsi:round(solePitch-shinForward),elbowFlex:round(fold(shoulder,elbow,hand)),
        elbowPlaneError,wristFlexion,wristDeviation,wristTwist,forearmTwist,
        thumbSideRiseMm,upperArmTilt:round(upperArmTilt),elbowOutMm:round((i?1:-1)*(elbow[0]-shoulder[0])*1000),
        heelMm:round(heel[1]*1000),ballMm:round(ball[1]*1000),toeMm:round(toe[1]*1000)};
    });
    return {rotations,points,sides};
  };
}
