import * as THREE from 'three';
import {createLapSupport} from './lap-support.mjs';
import {createJointSampler} from './joint-review.mjs';
import {handPoses,fistDigits,leftFistKnuckleOffsets,fingerClosure} from './hand-poses.mjs';
import {createPickupSupport} from './grip-measure.mjs';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const tau = Math.PI * 2;
const right = new THREE.Vector3(1, 0, 0);
const up = new THREE.Vector3(0, 1, 0);
const vector = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const quaternion = () => new THREE.Quaternion();
const damp = (a, b, rate, dt) => lerp(a, b, 1 - Math.exp(-rate * dt));

// Orientations repeat every revolution. Retain the branch of the observed
// twist separately from the limited roll actually applied to the forearm.
export function continuousTwist(angle, previous) {
  return previous === null ? angle : angle + tau * Math.round((previous-angle)/tau);
}

function cottonWeave() {
  const size = 96;
  const pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const fiber = Math.sin(x * Math.PI / 2) * Math.cos(y * Math.PI / 3)
        + .55 * Math.sin(y * Math.PI / 2) + .26 * Math.cos((x + y) * Math.PI / 4);
      const tone = 128 + Math.round(52 * fiber);
      pixels.set([tone, tone, tone, 255], (y * size + x) * 4);
    }
  }
  const texture = new THREE.DataTexture(pixels, size, size);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(7, 6);
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

function finishMaterials(root) {
  const weave = cottonWeave();
  root.traverse(part => {
    if (!part.isSkinnedMesh) return;
    part.castShadow = part.receiveShadow = true;
    part.frustumCulled = false;
    if (/Cotton|Hem|Cuff|Crew/.test(part.name)) {
      part.material.bumpMap = weave;
      part.material.bumpScale = .0006;
    }
  });
}

function createMotion(root, skin) {
  root.updateMatrixWorld(true);
  const named = Object.fromEntries(skin.skeleton.bones.map(bone => [bone.name.replace(/^mixamorig:?/, ''), bone]));
  const rest = new Map(skin.skeleton.bones.map(bone => [bone, {
    position: bone.getWorldPosition(vector()),
    rotation: bone.getWorldQuaternion(quaternion()),
    local: bone.quaternion.clone()
  }]));
  const measureJoints=createJointSampler(root,skin,rest);
  const {hasGripSupport,cupClosure,resetCupClosure}=createPickupSupport(skin);
  const hips = named.Hips;
  const anatomy = skin.userData.anatomy;
  const scale = anatomy.scale;
  const standingHip = rest.get(hips).position.y - anatomy.sole;
  const hipParentRest = hips.parent.matrixWorld.clone().invert();
  const costume = root.getObjectByName('Armature');
  const scratchQ = quaternion(), rootQ = quaternion(), parentQ = quaternion();
  const scratch = vector(), difference = vector(), temp = vector();
  const hipXYZ = vector(), headEuler = new THREE.Euler();
  const parentInverse = new THREE.Matrix4(), between = quaternion();
  const toJointSpace = bone => {
    bone.parent.updateWorldMatrix(true, false);
    scratchQ.copy(rootQ).premultiply(bone.parent.getWorldQuaternion(parentQ).invert());
    return scratchQ;
  };

  function rotate(bone, modelRotation) {
    bone.quaternion.copy(toJointSpace(bone)).multiply(modelRotation).multiply(rest.get(bone).rotation);
  }

  function aim(bone, child, direction) {
    const initial = temp.subVectors(rest.get(child).position, rest.get(bone).position).normalize();
    const target = difference.copy(direction).normalize();
    between.setFromUnitVectors(initial, target);
    rotate(bone, between);
  }

  function modelPosition(bone, target) {
    bone.getWorldPosition(target);
    return target.applyMatrix4(parentInverse);
  }

  const chain = (first, second, last) => ({
    first, second, last,
    upper: rest.get(first).position.distanceTo(rest.get(second).position),
    lower: rest.get(second).position.distanceTo(rest.get(last).position),
    start: vector(), span: vector(), side: vector(), bend: vector(), final: vector()
  });

  function solve(c, goal, pole) {
    modelPosition(c.first, c.start);
    c.span.subVectors(goal, c.start);
    const span = clamp(c.span.length(), Math.abs(c.upper-c.lower)+.001, c.upper+c.lower-.0005);
    c.span.normalize();
    c.final.copy(c.start).addScaledVector(c.span, span);
    const reach = (c.upper*c.upper - c.lower*c.lower + span*span) / (2*span);
    const lift = Math.sqrt(Math.max(0, c.upper*c.upper-reach*reach));
    c.side.copy(pole).addScaledVector(c.span, -pole.dot(c.span)).normalize();
    c.bend.copy(c.start).addScaledVector(c.span, reach).addScaledVector(c.side, lift);
    aim(c.first, c.second, scratch.subVectors(c.bend, c.start));
    aim(c.second, c.last, scratch.subVectors(c.final, c.bend));
  }

  const flatSoleSlot=25, pitchStep=.01;
  const toeExtensionLimit=.38, toeExtensionRatio=.95;
  // Sample each bare sole in the original bind pose. The contact height changes as
  // Ari rolls from heel to toes; the ankle pivot itself never sits on the tile.
  function soleProfile(ankle, toe, sign) {
    const foot = rest.get(ankle).position, ball = rest.get(toe).position;
    const {position: positions, skinIndex, skinWeight} = skin.geometry.attributes;
    const toeIndex = skin.skeleton.bones.indexOf(toe);
    const offsets = [];
    for (let i=0; i<positions.count; i++) {
      if (positions.getY(i)<.060 && positions.getX(i)*sign>0) {
        let weight = 0;
        for(let j=0;j<4;j++) if(skinIndex.getComponent(i,j)===toeIndex) weight+=skinWeight.getComponent(i,j);
        offsets.push([positions.getY(i)-foot.y, positions.getZ(i)-foot.z, weight]);
      }
    }
    const heights=Array.from({length:160}, (_,i) => {
      const pitch = (i-flatSoleSlot)*pitchStep;
      const toeAngle = -Math.min(toeExtensionLimit,Math.max(0,pitch)*toeExtensionRatio);
      const by = ball.y-foot.y, bz = ball.z-foot.z;
      return -Math.min(...offsets.map(([y,z,w])=>{
        const dy=y-by, dz=z-bz;
        const ry=y+w*(dy*(Math.cos(toeAngle)-1)-dz*Math.sin(toeAngle));
        const rz=z+w*(dy*Math.sin(toeAngle)+dz*(Math.cos(toeAngle)-1));
        return ry*Math.cos(pitch)-rz*Math.sin(pitch);
      }));
    });
    // Once the toes reach their extension limit, the whole forefoot rolls as
    // one surface. Its contact height is the instantaneous rolling radius.
    const rolls=[];
    for (let i=0; i<heights.length; i++) {
      const pitch=(i-flatSoleSlot)*pitchStep;
      if (pitch>toeExtensionLimit/toeExtensionRatio) {
        rolls.push(rolls[i-1]+pitchStep*(heights[i-1]+heights[i])/2);
      } else {
        const pivotZ=pitch>0 ? .129 : -.033;
        rolls.push(pivotZ*(1-Math.cos(pitch))+heights[flatSoleSlot]*Math.sin(pitch));
      }
    }
    return {heights,rolls};
  }

  const limbs = ['Right', 'Left'].map((side, i) => {
    const s = i === 0 ? -1 : 1;
    const hand = named[side+'Hand'];
    const middle = named[side+'HandMiddle1'];
    const along = vector().subVectors(rest.get(middle).position, rest.get(hand).position).normalize();
    const across = vector().subVectors(rest.get(named[side+'HandIndex1']).position,
      rest.get(named[side+'HandPinky1']).position).normalize();
    const curlAxis = vector().copy(across);
    // Curl the stock finger phalanges toward the inside of each palm.
    if (vector().copy(curlAxis).cross(along).dot(vector(-s, -.08, 0)) < 0) curlAxis.negate();
    const fingers = ['Thumb','Index','Middle','Ring','Pinky'].flatMap((finger, f) => [1,2,3].map((n) => {
      const first=named[side+'Hand'+finger+'1'],second=named[side+'Hand'+finger+'2'];
      const line=rest.get(second).position.clone().sub(rest.get(first).position).normalize();
      const axis=curlAxis.clone().projectOnPlane(line).normalize();
      const bone = named[side+'Hand'+finger+n];
      return { bone, local: rest.get(bone).local,
        axis: axis.applyQuaternion(rest.get(bone).rotation.clone().invert()),
        amount: [.56,.78,.44][n-1] * [.42,.82,.96,1.04,1.12][f] };
    }));
    return { s, side, hand, middle, fingers, sole: soleProfile(named[side+'Foot'],named[side+'ToeBase'],s), toe: named[side+'ToeBase'],
      groundY:0, stanceAnchor:vector(), stanceYaw:0, lockedStance:false, turnPlant:false,
      trackInset:0, takeoffInset:0,
      indexPad:i?10322:7180, shoulder:named[side+'Shoulder'],
      plantYaw: 0, turnLift: 0, lastFoot:vector(), seatPlant:vector(), brakePlant:vector(), braking:false,
      palmLength:.72*rest.get(hand).position.distanceTo(rest.get(middle).position),
      leg: chain(named[side+'UpLeg'], named[side+'Leg'], named[side+'Foot']),
      arm: chain(named[side+'Arm'], named[side+'ForeArm'], hand),
      legPole: vector(s*.04,0,1), elbowPole: vector(s*.45,-.42,-.8),
      ankle: vector(), wrist: vector(), sitAnkle: vector(), sitWrist: vector(), wristDirection: vector() };
  });
  const gripHand=limbs[0];
  const palmAxis=vector(0,0,1),foreAxis=vector(),relative=quaternion();
  const ladleStart=quaternion(),pickupHand=quaternion();
  let approachingLadle=false;
  const handWorld=quaternion(),foreWorld=quaternion(),upperWorld=quaternion(),twist=quaternion();
  const padPoint=vector(), padTarget=vector(), fixedHand=quaternion();
  const upperAxis=vector(), flexPlane=vector(), posedPlane=vector(), crossPlane=vector();
  // Rotate the forearm about the elbow-to-wrist line. The wrist position and
  // fitted hand orientation remain exact, including during pronation and release.
  function shareForearmRoll(limb,amount,dt,alignElbow=false){
    if(amount<.001)return;
    const fore=limb.arm.second,hand=limb.hand;
    hand.getWorldQuaternion(handWorld);fore.getWorldQuaternion(foreWorld);
    relative.copy(handWorld).multiply(limb.bindHandInverse)
      .multiply(rest.get(fore).rotation).multiply(parentQ.copy(foreWorld).invert());
    if(relative.w<0)relative.set(-relative.x,-relative.y,-relative.z,-relative.w);
    foreAxis.subVectors(limb.arm.final,limb.arm.bend).normalize().applyQuaternion(rootQ);
    const axial=relative.x*foreAxis.x+relative.y*foreAxis.y+relative.z*foreAxis.z;
    // A pure 180° swing has no defined twist. Hold the last observation until
    // the twist can be measured again.
    if(Math.hypot(axial,relative.w)>.0001)
      limb.twistAngle=continuousTwist(2*Math.atan2(axial,relative.w),limb.twistAngle);
    const observed=limb.twistAngle??0;
    // This is a correction of the IK frame, not an anatomical joint angle.
    // Limiting it at ±π leaves the wrist twisted when the IK frame crosses
    // that seam. Bound the twist left at the wrist, which is periodic.
    if(amount<limb.rollAmount && limb.rollAmount>.999)
      limb.releaseRoll=continuousTwist(0,limb.roll);
    limb.rollAmount=amount;
    const desired=lerp(limb.releaseRoll,observed-.14*Math.sin(observed),amount);
    const rollStep=dt*(alignElbow?7:16);
    limb.roll+=clamp(desired-limb.roll,-rollStep,rollStep);
    // A large pronation also turns the upper arm about its shaft. Reconstruct
    // the child frames in world space so neither joint endpoint moves.
    const upper=limb.arm.first;
    upperAxis.subVectors(limb.arm.bend,limb.arm.start).normalize().applyQuaternion(rootQ);
    upper.getWorldQuaternion(upperWorld);upper.parent.getWorldQuaternion(parentQ);
    let upperRoll=.58*Math.sin(limb.roll)*upperAxis.dot(foreAxis);
    if(alignElbow){
      // Turn the upper arm until the mesh’s elbow crease faces the bend.
      // Pronation can then turn the forearm without rotating that crease.
      flexPlane.copy(limb.bindFlex).applyQuaternion(upperWorld);
      flexPlane.addScaledVector(upperAxis,-flexPlane.dot(upperAxis)).normalize();
      posedPlane.copy(foreAxis).addScaledVector(upperAxis,-foreAxis.dot(upperAxis));
      const bendWeight=smoothstep(posedPlane.length(),.12,.50)*amount;
      posedPlane.normalize();
      const hingeRoll=Math.atan2(upperAxis.dot(crossPlane.crossVectors(flexPlane,posedPlane)),flexPlane.dot(posedPlane));
      upperRoll=lerp(upperRoll,hingeRoll,bendWeight);
    }
    twist.setFromAxisAngle(upperAxis,upperRoll);
    upper.quaternion.copy(parentQ.invert()).multiply(twist).multiply(upperWorld);
    twist.setFromAxisAngle(foreAxis,limb.roll);
    fore.parent.getWorldQuaternion(parentQ);
    fore.quaternion.copy(parentQ.invert()).multiply(twist).multiply(foreWorld);
    fore.getWorldQuaternion(parentQ);hand.quaternion.copy(parentQ.invert()).multiply(handWorld);
  }
  const bindPoint=bone=>rest.get(bone).position;
  for(const [index,limb] of limbs.entries()){
    const forward=vector().subVectors(bindPoint(limb.middle),bindPoint(limb.hand)).normalize();
    const vertical=vector().subVectors(bindPoint(named[limb.side+'HandIndex1']),bindPoint(named[limb.side+'HandPinky1']));
    vertical.addScaledVector(forward,-vertical.dot(forward)).normalize();
    const sideAxis=vector().crossVectors(vertical,forward);
    limb.gripToBind=quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(sideAxis,vertical,forward));
    limb.bindToGrip=limb.gripToBind.clone().invert();
    limb.bindHandInverse=rest.get(limb.hand).rotation.clone().invert();
    limb.bindFlex=vector().subVectors(bindPoint(limb.hand),bindPoint(limb.arm.second))
      .normalize().applyQuaternion(rest.get(limb.arm.first).rotation.clone().invert());
    limb.lapSupport=createLapSupport(root.getObjectByName('Cotton_Trousers'),skin,
      bindPoint(limb.leg.first),bindPoint(limb.leg.second),limb.s,sideAxis.clone().multiplyScalar(-limb.s));
    limb.lapLift=0;limb.lapTilt=0;limb.lapClock=0;limb.roll=0;limb.twistAngle=null;limb.rollAmount=0;limb.releaseRoll=0;limb.lapLine=vector();limb.fits={};
    function fitRotations(digits,knuckleOffsets){
      return limb.fingers.map((f,j)=>{
        const axis=vector(...digits[Math.floor(j/3)][j%3]);
        if(knuckleOffsets && j%3===0)axis.y+=knuckleOffsets[Math.floor(j/3)];
        if(index){axis.y*=-1;axis.z*=-1;}
        const angle=axis.length();
        axis.normalize().applyQuaternion(limb.gripToBind).applyQuaternion(rest.get(f.bone).rotation.clone().invert());
        return f.local.clone().multiply(quaternion().setFromAxisAngle(axis,angle));
      });
    }
    limb.fist=fitRotations(fistDigits,index?leftFistKnuckleOffsets:null);
    for(const [id,fit] of Object.entries(handPoses)){
      const center=vector(...fit.center);
      if(index)center.x*=-1;
      limb.fits[id]={center,pose:fitRotations(fit.digits)};
    }
  }
  const bindToGrip=gripHand.bindToGrip,gripCenter=gripHand.fits.tumbler.center;
  const palmToCupLocal=gripCenter.clone().addScaledVector(vector(0,0,1),-gripHand.palmLength)
    .applyQuaternion(gripHand.gripToBind).applyQuaternion(gripHand.bindHandInverse);
  const objectQ=quaternion(), objectFrame=quaternion(), objectWrist=vector(), objectSocket=vector();
  const gripFrame=quaternion(), gripRotation=quaternion(), looseHand=quaternion();
  const lapX=vector(),lapY=vector(),lapZ=vector(),lapBasis=new THREE.Matrix4(),lapRotation=quaternion();
  const gripWrist=vector(), handWorldRotation=quaternion();
  const faceParts = [];
  root.traverse(mesh => { if (mesh.morphTargetDictionary) faceParts.push(mesh); });
  const state = { clock: 0, phase: .005, walk: 0, turn: 0, sitting: 0, reach: 0, crouch:0, hold: 0, blinkTime: 2.7, blinkAge: 1 };
  const target = vector(), localTarget = vector(), direction = vector(0,0,1), previous = vector();
  const worldPos = vector(), deltaMove = vector(), inverseQ = quaternion(), q = quaternion(), euler = new THREE.Euler(0,0,0,'YXZ');
  const lip = vector(), otherEye = vector(), rim = vector(), sipWrist = vector(), cupAxis = vector();
  const intendedCup = vector(), safeCup = vector();
  const sipFingers = vector(.65,.73,.19).normalize();
  const sipApproach = 1.30; // Bring the rim in from the holding side, with the elbow beneath the glass.
  const sipElbowPole = vector(-.38,-1,.75), elbowGuide = vector();
  const kneeGuide = vector(), restElbow = vector(), lapCup = vector();
  let cupTilt = 0, cupOffset = 0;
  let reachIndex = 0;
  let hasPosition = false;
  const lastReachTarget=vector();
  let hasReachTarget=false, feetAnchored=false;
  const head = named.Head;
  let lastYaw = root.rotation.y, pivotStep = null, previousSpeed = 0;
  const yawDifference = (from,to) => Math.atan2(Math.sin(to-from),Math.cos(to-from));

  // At a standstill the root can turn while the planted ankle stays in the
  // same patch of tile. Only the stepping foot advances to the new heading.
  function pivotFeet(dt, speed, seated) {
    const yaw = root.rotation.y, delta = yawDifference(lastYaw,yaw);
    // Preserve both foot headings through the transfer and the first frame
    // back on the floor. The next real turn or step can move them again.
    if(feetAnchored){lastYaw=yaw;return;}
    if (!hasPosition || Math.abs(delta) > .65 || worldPos.distanceToSquared(previous) > .09) {
      pivotStep = null;
      for (const foot of limbs) {
        foot.plantYaw=yaw;foot.turnLift=0;foot.lockedStance=false;foot.turnPlant=false;foot.braking=false;
      }
    } else if (speed > .10 || seated > .01) {
      pivotStep = null;
      for (const foot of limbs) {
        foot.plantYaw = yaw + yawDifference(lastYaw,foot.plantYaw)*Math.exp(-18*dt);
        foot.turnLift = damp(foot.turnLift,0,22,dt);
      }
    } else {
      if (!pivotStep) {
        const rightLag=yawDifference(limbs[0].plantYaw,yaw), leftLag=yawDifference(limbs[1].plantYaw,yaw);
        // On equal footing lift the foot on the inside of the turn.
        // Once a foot has stepped, the trailing heading has priority.
        const i = Math.abs(Math.abs(rightLag)-Math.abs(leftLag))<.002
          ? (rightLag>0?1:0) : (Math.abs(rightLag)>Math.abs(leftLag)?0:1);
        const lag = i===0?rightLag:leftLag;
        if (Math.abs(lag) > .15) {
          const rate = dt > 0 ? delta/dt : 0;
          const duration = clamp(.57/Math.max(1,Math.abs(rate)),.14,.24);
          const lead = clamp(rate*duration*.72,-.53,.53);
          pivotStep = {i, age:0, duration, start:limbs[i].plantYaw, arc:lag+lead};
        }
      }
      if (pivotStep) {
        const step = pivotStep, foot = limbs[step.i];
        step.age += dt;
        const t = clamp(step.age/step.duration,0,1);
        foot.plantYaw = step.start + step.arc*smoothstep(t,0,1);
        foot.turnLift = Math.min(.058,.018+.035*Math.abs(step.arc))*Math.sin(Math.PI*t)**2;
        if (t === 1) pivotStep = null;
      }
    }
    lastYaw = yaw;
  }

  function update(dt, options = {}) {
    dt = clamp(dt || 0, 0, .075);
    const speed = clamp(Math.abs(options.speed || 0), 0, 3.2);
    const seated = clamp(Number(options.seated) || 0, 0, 1);
    const reach = clamp(Number(options.reach) || 0, 0, 1);
    if (reach > 0) reachIndex = options.leftHand ? 1 : 0;
    const sip = options.holding ? clamp(Number(options.sip)||0,0,1) : 0;
    const lift = smoothstep(sip,0,.80), tip = smoothstep(sip,.64,1);
    cupTilt = -.70*tip;
    cupOffset = .028*lift;
    state.clock += dt;
    state.sitting = options.plantForSeat || feetAnchored ? smoothstep(seated,0,1) : damp(state.sitting, seated, 7, dt);
    state.reach = damp(state.reach, reach, 16, dt);
    state.hold = damp(state.hold, options.holding ? 1 : 0, 9, dt);
    state.walk = damp(state.walk, smoothstep(speed, .025, .92) * (1-seated), speed > .05 ? 9 : 12, dt);
    root.updateWorldMatrix(true, false);
    parentInverse.copy(root.matrixWorld).invert();
    root.getWorldQuaternion(rootQ);
    root.getWorldPosition(worldPos);
    if (hasPosition) {
      deltaMove.subVectors(worldPos, previous).applyQuaternion(inverseQ.copy(rootQ).invert());
      deltaMove.y = 0;
      if (deltaMove.lengthSq() > 1e-8 && deltaMove.lengthSq() < .08 && speed > .05) {
        deltaMove.normalize();
        if(previousSpeed<.06){
          direction.copy(deltaMove);
          if(options.directionalSteps && Math.abs(deltaMove.x)>.72)state.phase=deltaMove.x<0?.505:.005;
        }else direction.lerp(deltaMove,1-Math.exp(-16*dt)).normalize();
      }
    }
    const lateral=options.directionalSteps?Math.abs(direction.x):0;
    const reverse=options.directionalSteps?Math.max(0,-direction.z):0;
    const sideStep=smoothstep(lateral,.22,.92);
    const jog=smoothstep(speed,1.65,2.50)*(1-sideStep)*(1-reverse);
    const forwardWalk=(1-jog)*(1-sideStep)*(1-reverse);
    const briskWalk=forwardWalk*smoothstep(speed,.88,1.25);
    const baseStride=lerp(1.03,1.46,smoothstep(speed,.48,1.55))+.20*smoothstep(speed,1.55,2.65);
    // A comfortable forward walk covers more ground per step as speed rises.
    const walkStride=1.51+.66*(Math.min(speed,1.65)-1.30);
    const forwardStride=.18*jog+scale*lerp(baseStride,walkStride,briskWalk);
    const fullStride=lerp(lerp(forwardStride,.83,reverse),.56,sideStep);
    const stride=Math.min(fullStride,speed*1.25);
    const legWeight=stride/fullStride;
    // At half a cycle the two ankles may differ by half a lateral stride.
    // Reserve a gap between them at the gather, with a wider opening step.
    const stepSpan=stride*lerp(1,state.walk,sideStep);
    const restHalfWidth=.112;
    const openHalfWidth=Math.max(restHalfWidth,.071+.25*lateral*stepSpan);
    const forwardTrack=forwardWalk*smoothstep(direction.z,.86,.99);
    if(stride>0)state.phase=(state.phase+dt*speed/stride)%1;
    pivotFeet(dt,speed,seated);
    state.readyToSit=!pivotStep && limbs.every(limb=>limb.turnLift<.002 &&
      Math.abs(yawDifference(limb.plantYaw,root.rotation.y))<.151);
    previous.copy(worldPos); hasPosition = true;
    const plantForSeat=Boolean(options.plantForSeat);
    if(plantForSeat && !feetAnchored) {
      for(const limb of limbs)limb.seatPlant.copy(limb.lastFoot);
    }
    feetAnchored=plantForSeat;
    const p = state.phase*tau, moving = state.walk, sit = state.sitting;
    const seatHeight = Number.isFinite(options.seatHeight) ? options.seatHeight : .46;
    // Integrate breathing phase so changing pace or taking support never restarts the cycle.
    state.breathPhase+=dt*(1.71+.57*moving+.34*smoothstep(speed,1.5,2.7));
    const breath=Math.sin(state.breathPhase)*(1-.32*Math.max(state.reach,lift,Math.min(1,sit)));
    if(options.reachTarget?.isVector3) {
      lastReachTarget.copy(options.reachTarget);
      hasReachTarget=true;
    } else if(state.reach<.001 || reach>0)hasReachTarget=false;
    const lowTarget=hasReachTarget?1-smoothstep(lastReachTarget.y-worldPos.y,.10,1.22):0;
    // Even when the player cancels a reach, the planted legs must lift the body.
    // Load the legs before the fingers extend. Retain a bounded recovery after
    // an interrupted reach, including when the original target disappears.
    state.crouch=Math.max(lowTarget*smoothstep(state.reach,0,.90)*(1-sit),state.crouch-1.95*dt);
    const crouch=state.crouch;
    const gripHeight=hasReachTarget?lastReachTarget.y-worldPos.y:Infinity;
    // A thin housing flat on the tile puts the socket below the rim of a
    // fallen cup. Supply that difference with the legs while both soles plant.
    const lowGrip=options.objectGrip ? (1-smoothstep(gripHeight,.10,.28))*
      (.079+.045*(1-smoothstep(gripHeight,.015,.065))) : 0;
    state.lowGrip=damp(state.lowGrip||0,lowGrip,12,dt);
    const riseLoad=clamp(options.riseLoad||0,0,1);
    const seatHinge=plantForSeat?Math.max(Math.sin(Math.PI*seated),riseLoad):0;
    // The pelvis and spine follow sustained turns without snapping on alternating steering inputs.
    state.turn = damp(state.turn,clamp(Number(options.turnRate)||0,-3,3)/3,7,dt);
    const turn = state.turn;
    const sway = -Math.sin(p-.09)*moving;
    const strideDrop=.012*smoothstep(speed,.7,1.38)*(1-smoothstep(speed,1.7,2.45));
    const walkBase = scale*(.977-strideDrop-.038*smoothstep(speed,1.15,2.32)-.013*Math.cos(2*p-.12))
      -.001*briskWalk;
    // The stance knee reopens as the body passes the planted foot. Running
    // instead compresses after strike and reaches its apex near flight.
    const halfPhase=state.phase%0.5;
    // Ease vertical velocity to zero when support passes to the other foot.
    const stanceWave=Math.sin(2*Math.PI*halfPhase);
    const rise=stanceWave*stanceWave;
    const stanceRise=.032*lerp((.09+.91*rise)**.425,1-.80*(1-rise)**2,briskWalk)*smoothstep(speed,.84,1.25);
    const runHip=scale*(.975-.017*Math.cos(2*(p-.14*tau)));
    const walkingHip=lerp(walkBase+stanceRise,runHip,jog);
    const uprightHip = lerp(standingHip,walkingHip,moving) + breath*.0015;
    // A higher mattress slopes the thighs down toward the planted feet.
    // Compensate for that slope at the rear trouser contact on both seats.
    const recline=clamp(options.recline||0,0,1);
    const sink=clamp(options.compression||0,0,.08);
    // Relax only after the seat takes the pelvis. Bring the limbs back under
    // control as the trunk comes forward to stand.
    const settled = smoothstep(sit,.65,.99)*(1-riseLoad);
    // With the feet closer, the trousers bear on a different part of the
    // cushion. Follow its depression and the slope of the backrest.
    const tuckedStance=smoothstep(options.seatStepBack||0,.035,.14);
    const tuckedRecline=recline*tuckedStance;
    const seatOffset = .214 - .047*clamp(seatHeight-.48,0,.12)
      + .005*smoothstep(sink,.008,.035) + .004*smoothstep(sink,.039,.055)
      + .009*tuckedStance*smoothstep(seatHeight,.49,.55) - .034*tuckedStance*smoothstep(sink,.040,.054);
    const splitFloor = options.floorAt ? Math.abs(limbs[0].groundY-limbs[1].groundY)*.47 : 0;
    const thighHeight = -splitFloor-.019*(options.objectGrip?.sockets.length===2?options.objectGrip.closure:0)+lerp(uprightHip,seatHeight+seatOffset-sink+.008*recline,sit) - (standingHip-.396*scale+state.lowGrip)*crouch;
    const shiftToSupport = (limbs[0].turnLift-limbs[1].turnLift)*.32;
    const braceShift=(reachIndex===0?1:-1)*.036*crouch;
    hipXYZ.set(.021*sway*(1-sit)+.012*turn+shiftToSupport+braceShift+.008*sit, thighHeight,
      lerp(.025,-.040,sit)-.112*recline+.017*tuckedRecline+.013*moving-.125*crouch);
    hips.position.copy(hipXYZ).applyMatrix4(hipParentRest);
    const hipYaw = .078*Math.cos(p-.06)*moving;
    rotate(hips, q.setFromEuler(euler.set(.016*moving+.55*crouch+.27*seatHinge-.115*recline, hipYaw, .025*sway+.013*turn,'YXZ')));
    const support=lerp(.60,.41,jog);
    let turnDrop=0;
    for(const [i,limb] of limbs.entries()){
      const phase=(state.phase+i*.5)%1;
      if(!limb.turnPlant || phase>support || plantForSeat)continue;
      const hip=modelPosition(limb.leg.first,limb.leg.start);
      target.copy(limb.stanceAnchor).applyMatrix4(parentInverse);
      const reach=limb.leg.upper+limb.leg.lower-.003;
      const spanSq=(hip.x-target.x)**2+(hip.z-target.z)**2;
      const vertical=Math.sqrt(Math.max(0,reach*reach-spanSq));
      turnDrop=Math.max(turnDrop,hip.y-target.y-vertical);
    }
    state.turnDrop=Math.max(Math.min(.065,turnDrop),(state.turnDrop||0)*Math.exp(-14*dt));
    hipXYZ.y-=state.turnDrop;
    hips.position.copy(hipXYZ).applyMatrix4(hipParentRest);
    // Above a counter, bring the shoulder over the planted feet to finish a
    // long reach. Floor pickups already get their forward travel from the crouch.
    let counterLean = 0;
    if (hasReachTarget) {
      const span = Math.hypot(lastReachTarget.x-worldPos.x,lastReachTarget.z-worldPos.z);
      const elevation = lastReachTarget.y-worldPos.y;
      counterLean = .25*smoothstep(span,.40,.61)*smoothstep(elevation,.55,.89)*(1-sit)*state.reach;
    }
    const object=options.objectGrip;
    if(!object?.padDriven)resetCupClosure();
    const burden=object?.sockets.length===2 ? object.closure : 0;
    state.lookYaw=damp(state.lookYaw,clamp(options.lookYaw||0,-.72,.72),13,dt);
    state.lookPitch=damp(state.lookPitch,clamp(options.lookPitch||0,-.45,.52),13,dt);
    state.attention=damp(state.attention,options.attending?1:0,14,dt);
    const glance=state.lookYaw*(1-Math.max(state.reach,lift));
    const gazeFollow=.12*glance*smoothstep(Math.abs(glance),.24,.58);
    const bend = .105*burden+.036*moving + sit*.072 - .37*recline + .54*seatHinge + state.reach*.049 + counterLean + 1.13*crouch;
    for (const [index,bone] of [named.Spine,named.Spine1,named.Spine2].entries()) {
      const twist = (index-1)*(-.062*Math.cos(p-.16)*moving + .10*turn) + index*.5*gazeFollow;
      // Each requested rotation is in model space. Differentiate the three
      // orientations so the mid and upper links actually flex under a deep hinge.
      const shared = [-.137,-.020,.098][index]*crouch
        + [-.120,-.012,.069][index]*seatHinge + [.040,0,-.040][index]*recline;
      rotate(bone, q.setFromEuler(euler.set(bend + shared + (index+1)*breath*.0026, twist, -.009*sway,'YXZ')));
    }
    let gazeYaw = Math.sin(state.clock*.63)*.037-.05*lift;
    let gazePitch = .009*breath + .12*Math.sin(Math.PI*lift) - .10*tip;
    const lookWeight=1-Math.max(state.reach,lift);
    gazeYaw+=glance;
    gazePitch+=state.lookPitch*lookWeight;
    if (hasReachTarget) {
      localTarget.copy(lastReachTarget).applyMatrix4(parentInverse);
      const eye = modelPosition(head,target);
      target.subVectors(localTarget, eye);
      gazeYaw += clamp(Math.atan2(target.x,target.z),-.64,.64)*state.reach;
      gazePitch += clamp(-Math.atan2(target.y,Math.hypot(target.x,target.z)),-.3,.42)*state.reach;
    }
    // Bridge chest and skull through the lower cervical link as the chest tips.
    // The global gaze target continues to steer the head independently.
    rotate(named.Neck, q.setFromEuler(headEuler.set(gazePitch*.4+.69*crouch+.43*(bend-1.13*crouch),gazeYaw*.45+.035*turn,0,'YXZ')));
    rotate(head, q.setFromEuler(headEuler.set(gazePitch+.014*Math.sin(p)*moving+.42*crouch,gazeYaw+.065*turn,-.012*sway,'YXZ')));
    if(sip>0){
      // This vertex is the center of the fitted lower lip. The 38 mm rim rolls
      // around it after the lift finishes, keeping the glass outside the face.
      head.updateWorldMatrix(true,false);
      skin.parent.updateWorldMatrix(true,false);
      skin.updateMatrixWorld(true);
      skin.getVertexPosition(anatomy.lowerLip,lip).applyMatrix4(skin.matrixWorld).applyMatrix4(parentInverse);
      rim.set(0,.059,-.038).applyAxisAngle(right,cupTilt).applyAxisAngle(up,sipApproach*lift);
      sipWrist.copy(lip).sub(rim).addScaledVector(sipFingers,-limbs[0].palmLength);
      sipWrist.x -= .028;
    }

    const rollDuration=.32; // Fraction of support spent rolling onto the toes.
    const toeOffPitch=lerp(.98,1.15,smoothstep(speed,1.25,1.60));
    const stepCenter=-(.030+.032*smoothstep(speed,1.18,1.57))*briskWalk;
    for (let i = 0; i<limbs.length; i++) {
      const limb = limbs[i], sign = limb.s;
      const phase = (state.phase+i*.5)%1;
      let toeRelease=1;
      let offset, footLift = 0, pitch = 0;
      if (phase <= support) {
        const t = phase/support;
        offset = (.5-t)*support*stepSpan;
        const heelRiseStart=lerp(.78,.70,jog);
        const heelRise=.30*smoothstep(t,heelRiseStart,1)+.18*smoothstep(t,.82,1);
        // Roll the trailing ankle up and forward around the planted toes.
        // Keep rolling through toe-off as the opposite leg accepts weight.
        const walkRise=toeOffPitch*Math.max(0,(t-(1-rollDuration))/rollDuration)**2;
        pitch = -.21*(1-smoothstep(t,0,.25)) + lerp(heelRise,walkRise,briskWalk);
      } else {
        const t = (phase-support)/(1-support);
        // Smooth acceleration through toe-off and a quiet heel-first landing.
        const progress=lerp(t,Math.pow(t,1.42),jog);
        const step = progress*progress*(3-2*progress);
        offset = (step-.5)*support*stepSpan;
        // Match the planted foot's ground speed where swing begins and ends.
        const departure=(phase-support)*(1-smoothstep(t,0,.19));
        const arrival=(1-phase)*smoothstep(t,.81,1);
        offset+=briskWalk*stepSpan*(arrival-departure);
        const arc=Math.sin(Math.PI*t);
        const clearance=lerp(.081,.151,jog)-.005*briskWalk;
        footLift = clearance*Math.pow(arc,lerp(1.3,.97,jog));
        const swingPitch=.48*(1-t)-.21*t+lerp(.27,.76,jog)*arc;
        // Carry the final stance angular velocity into swing, then level the sole.
        const releaseRate=2*(1-support)/(rollDuration*support);
        const toeRoll=toeOffPitch*(1+releaseRate*t*Math.exp(-12*t));
        const walkPitch=toeRoll*(1-smoothstep(t,0,.72))-.21*smoothstep(t,.61,.96);
        pitch=lerp(swingPitch,walkPitch,briskWalk);
        toeRelease=1-smoothstep(t,0,.37);
      }
      // A backstep first touches with the forefoot. A lateral placement
      // approaches nearly flat and does not borrow the forward heel rocker.
      const backT=phase<=support?phase/support:(phase-support)/(1-support);
      const backPitch=phase<=support ? .12*(1-smoothstep(backT,0,.42))-.045*smoothstep(backT,.7,1)
        : lerp(-.045,.12,smoothstep(backT,0,1));
      pitch=lerp(pitch,backPitch,reverse)*(1-sideStep*.94);
      if(phase>support)toeRelease=lerp(toeRelease,1,reverse*smoothstep(backT,.66,.96));
      // Straight walking places the ankles roughly 13% of a leg length apart.
      // Change lanes with the airborne foot and keep the last placement at rest.
      const swingProgress=(phase-support)/(1-support);
      const sidestep=phase>support ? .008*Math.sin(Math.PI*swingProgress)**2*moving : 0;
      if(phase<=support)limb.takeoffInset=limb.trackInset;
      else if(speed>.05 && !feetAnchored){
        const walkHalfWidth=.065*(limb.leg.upper+limb.leg.lower);
        let inset=(restHalfWidth-walkHalfWidth)*forwardTrack;
        if(lateral>.03){
          // A switch to strafing can carry the hips across the planted foot.
          // Land outside its actual footprint, including diagonal changes.
          target.copy(limbs[1-i].lastFoot).applyMatrix4(parentInverse);
          const openX=sign*(openHalfWidth+sidestep)+direction.x*(offset+stepCenter);
          inset=Math.min(inset,sign*(openX-target.x)-.10);
        }
        limb.trackInset=lerp(limb.takeoffInset,inset,smoothstep(swingProgress,0,.88));
      }
      const halfWidth=openHalfWidth-limb.trackInset;
      const angle = pitch*legWeight*(1-sit);
      const slot = clamp(flatSoleSlot+angle/pitchStep,0,limb.sole.heights.length-1.001);
      const lo = Math.floor(slot);
      const soleHeight = lerp(limb.sole.heights[lo],limb.sole.heights[lo+1],slot-lo)+.0009;
      limb.ankle.set(sign*(halfWidth+sidestep), soleHeight + footLift*legWeight, lerp(i===0?.006:-.018,-.002,legWeight))
        .addScaledVector(direction, offset+stepCenter);
      let footYaw = yawDifference(root.rotation.y,limb.plantYaw);
      // Roll about the heel or ball on the tile. Rotating in place about the
      // ankle alone sweeps those skin landmarks along the floor.
      const rollOffset=lerp(limb.sole.rolls[lo],limb.sole.rolls[lo+1],slot-lo);
      limb.ankle.applyAxisAngle(up,footYaw);
      const stancePhase=phase/support;
      const flatStance=speed>.06 && !plantForSeat && !seated && stancePhase>=.13 && stancePhase<.87;
      if(flatStance && !limb.lockedStance){
        limb.stanceAnchor.copy(limb.ankle).applyMatrix4(root.matrixWorld);
        limb.stanceYaw=limb.plantYaw;
      }
      if(!limb.lockedStance || speed<.06 || plantForSeat || seated || stancePhase<.13)limb.turnPlant=false;
      if(flatStance && Math.abs(yawDifference(limb.stanceYaw,limb.plantYaw))>.18)limb.turnPlant=true;
      // A change of heading can take the hip far from its old line of travel.
      // Roll off the planted ball, then carry the old heading into the lifted swing.
      const turningSupport=limb.turnPlant && swingProgress<.52;
      if(flatStance || turningSupport){
        const release=turningSupport?smoothstep(swingProgress,0,.52):smoothstep(stancePhase,.67,.87);
        const weight=smoothstep(stancePhase,.13,.20)*(1-release);
        target.copy(limb.stanceAnchor).applyMatrix4(parentInverse).sub(limb.ankle);target.y=0;
        limb.ankle.addScaledVector(target,weight);
        footYaw+=yawDifference(limb.plantYaw,limb.stanceYaw)*weight;
      }
      limb.lockedStance=flatStance || turningSupport;
      // Lock the foot placement first so the heel can still roll at contact.
      limb.ankle.x+=Math.sin(footYaw)*rollOffset;
      limb.ankle.z+=Math.cos(footYaw)*rollOffset;
      limb.ankle.y += limb.turnLift;
      if(seated || plantForSeat || limb.turnLift>.001 || Math.abs(turn)>.16 ||
          speed>previousSpeed+.001 || (speed>.04 && phase>support-.04)) limb.braking=false;
      if(!limb.braking && speed>.12 && speed<previousSpeed-.001 && phase>.10 && phase<.42 &&
          !seated && Math.abs(turn)<.16){
        limb.brakePlant.copy(limb.lastFoot);limb.braking=true;
      }
      if(limb.braking){
        target.copy(limb.brakePlant).applyMatrix4(parentInverse);
        if(Math.hypot(target.x-limb.ankle.x,target.z-limb.ankle.z)<.16){
          limb.ankle.x=target.x;limb.ankle.z=target.z;
        }else limb.braking=false;
      }
      limb.sitAnkle.set(sign*.132*scale, limb.sole.heights[flatSoleSlot]+.001, (.321 + .018*i)*scale);
      if(feetAnchored){
        // Take two short backing steps before loading the seat. Keep these
        // world footprints through descent and rise, then step out in reverse.
        const step=clamp((options.seatFootwork||0)*2-i,0,1);
        const distance=Math.max(0,(options.seatStepBack||0)+(i===0?.021:-.021));
        const progress=smoothstep(step,0,1), travel=distance*progress;
        // Open the walking stance one foot at a time to support the seat transfer.
        const outward=sign*limb.trackInset*progress;
        limb.ankle.copy(limb.seatPlant);
        limb.ankle.x+=Math.cos(limb.plantYaw)*outward-Math.sin(root.rotation.y)*travel;
        limb.ankle.z-=Math.sin(limb.plantYaw)*outward+Math.cos(root.rotation.y)*travel;
        limb.ankle.y+=Math.min(.042,Math.hypot(distance,limb.trackInset)*.30)*Math.sin(Math.PI*step)**2;
        limb.ankle.applyMatrix4(parentInverse);
      }
      else limb.ankle.lerp(limb.sitAnkle, sit);
      if(options.floorAt && !feetAnchored){
        // The wide toe and angled heel can cross an edge before the ankle
        // centre. Sample the final planted footprint after all horizontal locks.
        target.copy(limb.ankle).applyMatrix4(root.matrixWorld);
        const facing=root.rotation.y+footYaw, fx=Math.sin(facing),fz=Math.cos(facing);
        const forward=.194+.03*(footLift/.096), approach=.21*legWeight;
        const across=.057, inside=sign*.012;
        let ground=0;
        for(const z of [-.061,.096,forward])for(const x of [inside-across,inside+across]){
          ground=Math.max(ground,options.floorAt(target.x+x*fz+z*fx,target.z-x*fx+z*fz,approach));
        }
        limb.groundY=ground;
        limb.ankle.y+=ground-worldPos.y;
      }
      // The hips open over the planted soles. The slightly different femur
      // rotations leave room for the forearms between the knees.
      kneeGuide.copy(limb.legPole);
      kneeGuide.x += sign*(i===0?.24:.20)*settled;
      solve(limb.leg, limb.ankle, kneeGuide);
      rotate(limb.leg.last, q.setFromEuler(euler.set(angle,footYaw,0,'YXZ')));
      // Extend about the fitted forefoot axis during heel rise, then release
      // through swing. The lookup above includes the corresponding skinned sole.
      rotate(limb.toe,q.setFromEuler(euler.set(angle-Math.min(toeExtensionLimit,toeExtensionRatio*Math.max(0,angle))*toeRelease,footYaw,0,'YXZ')));

      const swing = -Math.cos(phase*tau-.12)*.173*moving;
      // Hang the free arm from its animated shoulder. Reserve a little elbow
      // flex at rest, then blend into the existing stride and action targets.
      const reaching = i===reachIndex ? state.reach : 0;
      const occupied = object?.sockets[i] ? object.amount : 0;
      const clavicleAdvance = .14*reaching+.045*occupied-.045*Math.cos(phase*tau-.12)*moving;
      const clavicleLift = .065*reaching+(i===0?.090*lift:0)-.072*settled*(1-Math.max(reaching,i===0?lift:0));
      // Apply the offset in the chest's bind frame so its socket also follows
      // the chest during a turn. Arm IK then starts at the translated shoulder.
      const shoulder=limb.shoulder, chest=rest.get(shoulder.parent).rotation;
      q.setFromEuler(euler.set(0,-sign*clavicleAdvance,sign*clavicleLift,'YXZ'));
      shoulder.quaternion.copy(chest).invert().multiply(q).multiply(chest).multiply(rest.get(shoulder).local);
      const socket=modelPosition(limb.arm.first,limb.arm.start);
      limb.wrist.copy(socket);
      const length = (limb.arm.upper + limb.arm.lower) * .986;
      const outward = .070*scale, forward = .071*scale;
      limb.wrist.x += sign * outward;
      limb.wrist.z += forward;
      limb.wrist.y -= Math.sqrt(length*length - outward*outward - forward*forward);
      target.set(sign*.237, .873 + .12*Math.abs(swing)+.115*jog, .063+swing*(1+.27*jog)+.075*jog).multiplyScalar(scale);
      if (moving>0 && forwardWalk>0) {
        // Swing from the moving shoulder, retaining a small bend at full backswing.
        const dx=sign*.055*scale-.32*(socket.x-rest.get(limb.arm.first).position.x);
        const dz=.058*scale+swing;
        const flex=THREE.MathUtils.degToRad(24-9*Math.cos(phase*tau+.06));
        const {upper,lower}=limb.arm;
        const spanSq=upper*upper+lower*lower+2*upper*lower*Math.cos(flex);
        const drop=Math.sqrt(spanSq-dx*dx-dz*dz);
        target.lerp(scratch.set(socket.x+dx,socket.y-drop,socket.z+dz),forwardWalk);
      }
      limb.wrist.lerp(target,moving);
      // Follow each solved femur as the pelvis settles into either support.
      // Land on the outside half of the thigh so the forearm clears the shirt.
      const lapWeight=smoothstep(sit,.34,.98);
      const lapFraction = lerp(.57, (i===0?.52:.50)-.11*recline, settled);
      limb.sitWrist.lerpVectors(limb.leg.start,limb.leg.bend,lapFraction);
      limb.sitWrist.y+=.126*scale;limb.sitWrist.x+=sign*.066;
      limb.lapLine.subVectors(limb.leg.bend,limb.leg.start);
      limb.lapLine.x-=sign*.045;limb.lapLine.y=0;limb.lapLine.normalize();
      const freeLap=lapWeight>.001 && !(object?.sockets[i]||i===0&&options.holding);
      if(freeLap){
        limb.leg.first.updateWorldMatrix(true,true);
        limb.lapSupport.fit(limb.sitWrist,limb.lapLine,parentInverse);
        limb.sitWrist.y+=limb.lapLift;
      }else{limb.lapLift=0;limb.lapTilt=0;limb.lapClock=0;}
      limb.wrist.lerp(limb.sitWrist,lapWeight);
      if(riseLoad>0 && !(i===0 && options.holding)) {
        target.lerpVectors(limb.leg.start,limb.leg.bend,.78);
        target.x+=sign*.029;target.y+=.076;
        limb.wrist.lerp(target,riseLoad);
      }
      if(i!==reachIndex && !(i===0 && options.holding)) {
        // The free palm balances on its own thigh. Take the target from this
        // frame's solved knee so the arm follows differences in stance.
        target.lerpVectors(limb.leg.start,limb.leg.bend,.76);
        target.x+=sign*.045;target.y+=.089;target.z+=.020;
        limb.wrist.lerp(target,crouch);
      }
      const handReach = i===reachIndex ? lerp(state.reach,smoothstep(state.reach,.10,1),lowTarget) : 0;
      const handHold = i===0 ? state.hold : 0;
      if (i===0) {
        if (state.hold>.001) {
          target.set(-.198*scale,1.086*scale,.304*scale);
          // An upright glass beside the loaded thigh can rise to the mouth
          // with elbow flexion, starting from a supported seated posture.
          lapCup.lerpVectors(limb.leg.start,limb.leg.bend,.40);
          lapCup.x-=.045;lapCup.y+=.245;
          target.lerp(lapCup,sit);
          limb.wrist.lerp(target,state.hold);
        }
        if(sip>0){
          limb.wrist.lerp(sipWrist,lift);
          // Bring the glass around the chin on the way up and down.
          limb.wrist.z+=.080*Math.sin(Math.PI*lift);
        }
      }
      const pickingLadle=object?.grasp==='ladle' && object.approaching && object.sockets[i];
      if (handReach>.001 && !pickingLadle) {
        target.set(sign*.205,lerp(1.06,seatHeight+.40,sit),.495);
        if (hasReachTarget) {
          target.copy(localTarget);
          target.z -= .083*scale;  // The palm extends beyond the wrist pivot.
          target.y += .025*scale;
        }
        limb.wrist.lerp(target,handReach);
      }
      // An unoccupied hand follows the forearm with the knuckles below the wrist.
      limb.wristDirection.set(sign*.11,-.95,.22)
        .lerp(target.set(sign*.04,-.23,.97),Math.max(sit*.82,handHold,handReach)).normalize();
      if(lapWeight){
        target.subVectors(limb.leg.bend,limb.leg.start).normalize();target.x-=sign*.14;
        limb.wristDirection.lerp(target.normalize(),lapWeight*(1-Math.max(handHold,handReach))).normalize();
      }
      if(i===0 && sip>0)limb.wristDirection.lerp(sipFingers,lift).normalize();
      if(i===0 && handHold>.001){
        // Preserve the intended cup arc as the palm and fingers wrap around it.
        // Roll the wrist around the cylinder during a sip without sliding the pads.
        gripFrame.setFromAxisAngle(up,sipApproach*lift).multiply(q.setFromAxisAngle(right,cupTilt))
          .multiply(q.setFromAxisAngle(up,.55*lift));
        if(options.carryRotation)gripFrame.copy(rootQ).invert().multiply(options.carryRotation);
        gripRotation.copy(gripFrame).multiply(bindToGrip);
        intendedCup.copy(limb.wrist).addScaledVector(limb.wristDirection,limb.palmLength);
        intendedCup.x+=cupOffset;
        if(options.holding && options.constrainCup){
          intendedCup.applyMatrix4(root.matrixWorld);
          options.constrainCup(intendedCup,safeCup);
          intendedCup.copy(safeCup).applyMatrix4(parentInverse);
        }
        gripWrist.copy(gripCenter).applyQuaternion(gripFrame).negate().add(intendedCup);
        limb.wrist.lerp(gripWrist,handHold);
      }
      const grasp=object?.sockets[i] ? limb.fits[object.grasp] : null;
      if(grasp){
        objectQ.copy(rootQ).invert().multiply(object.rotation);
        objectFrame.copy(objectQ).multiply(object.frame);
        objectSocket.copy(object.sockets[i]).applyQuaternion(object.rotation).add(object.position).applyMatrix4(parentInverse);
        objectWrist.copy(grasp.center).applyQuaternion(objectFrame).negate().add(objectSocket);
        limb.wrist.lerp(objectWrist,object.amount);
      }
      elbowGuide.copy(limb.elbowPole);
      restElbow.set(sign*.12,-1,-.25);
      const lapElbowWidth=lerp(.50,.25,handHold);
      elbowGuide.lerp(target.set(sign*lapElbowWidth,-1,-.22),settled);
      if(i===0 && sip>0)elbowGuide.lerp(sipElbowPole,lift);
      if(grasp && (object.grasp==='remote'||object.grasp==='ladle')){
        // Balance the weight of the upper arm against the knuckle direction.
        // The forearm turns toward the tool while the wrist stays in line.
        target.copy(palmAxis).applyQuaternion(objectFrame).negate();
        const palmWeight=object.grasp==='ladle'?.58+.29*(object.worktop||0):.48;
        restElbow.lerp(target,palmWeight);
        if(object.grasp==='remote')restElbow.x+=sign*.12;
        if(object.stir)restElbow.x+=sign*.19*object.stir;
        elbowGuide.lerp(restElbow,object.amount);
      }else if(grasp && object.grasp!=='tumbler'){
        // Bring the elbow behind the intended palm line. The side bias keeps
        // the flanks clear while maintaining the same object socket.
        target.copy(palmAxis).applyQuaternion(objectFrame).negate();
        target.x+=sign*.36;target.z-=.12;
        elbowGuide.lerp(target,object.amount*.87);
      }
      const study=options.handStudy?.side===limb.side ? options.handStudy : null;
      if(study){
        limb.wrist.set(sign*.23,1.055,.30);
        elbowGuide.set(sign*.30,-.64,-.55);
      }
      solve(limb.arm,limb.wrist,elbowGuide);
      const freeSwing=moving*forwardWalk*(1-sit)*(1-Math.max(handHold,handReach,occupied));
      if (freeSwing>0) {
        scratch.subVectors(limb.arm.final,limb.arm.bend).normalize();
        limb.wristDirection.lerp(scratch,.55*freeSwing).normalize();
      }
      aim(limb.hand,limb.middle,limb.wristDirection);
      if(lapWeight>.001){
        // Put the palm face on the upper thigh. Opposite hands are mirrored.
        lapZ.copy(limb.lapLine);lapZ.y+=limb.lapTilt;lapZ.normalize();
        lapX.set(0,sign,0).addScaledVector(lapZ,-sign*lapZ.y).normalize();
        lapY.crossVectors(lapZ,lapX);
        lapRotation.setFromRotationMatrix(lapBasis.makeBasis(lapX,lapY,lapZ)).multiply(limb.bindToGrip);
        looseHand.copy(limb.hand.quaternion);rotate(limb.hand,lapRotation);
        limb.hand.quaternion.copy(looseHand.slerp(limb.hand.quaternion,lapWeight*(1-Math.max(handHold,handReach))));
      }
      if(i===0 && handHold>.001){
        looseHand.copy(limb.hand.quaternion);
        rotate(limb.hand,gripRotation);
        limb.hand.quaternion.copy(looseHand.slerp(limb.hand.quaternion,handHold));
      }
      if(i===0 && pickingLadle && !approachingLadle){
        limb.hand.getWorldQuaternion(ladleStart);
        pickupHand.copy(limb.hand.quaternion);
      }
      if(i===0)approachingLadle=Boolean(pickingLadle);
      if(grasp){
        looseHand.copy(limb.hand.quaternion);
        gripRotation.copy(objectFrame).multiply(limb.bindToGrip);
        rotate(limb.hand,gripRotation);
        if(pickingLadle){
          // A fixed starting orientation keeps the approaching palm on the
          // same arc even as shoulder and elbow turn under it.
          limb.hand.getWorldQuaternion(handWorld);
          fixedHand.slerpQuaternions(ladleStart,handWorld,object.amount);
          limb.hand.quaternion.copy(limb.hand.parent.getWorldQuaternion(parentQ).invert()).multiply(fixedHand);
        }else limb.hand.quaternion.copy(looseHand.slerp(limb.hand.quaternion,object.amount));
      }
      const operatingFixture=options.fixture && i===reachIndex && handReach>.002;
      if(study){
        // Start in the forearm's bind-relative frame. Turn the palm about
        // the elbow-to-wrist axis using the same roll solver as the props.
        const parent=limb.hand.parent.getWorldQuaternion(parentQ);
        foreAxis.subVectors(limb.arm.final,limb.arm.bend).normalize().applyQuaternion(rootQ);
        handWorld.copy(parent).multiply(rest.get(limb.hand).local)
          .premultiply(twist.setFromAxisAngle(foreAxis,study.turn));
        limb.hand.quaternion.copy(parent.invert()).multiply(handWorld);
        shareForearmRoll(limb,1,dt,true);
      }else if(!operatingFixture && (grasp || handHold>.001 || lapWeight>.001))
        shareForearmRoll(limb,Math.max(grasp?object.amount:0,handHold,lapWeight),dt,Boolean(grasp && object.grasp==='ladle'));
      else if(!operatingFixture){limb.roll=0;limb.twistAngle=null;limb.rollAmount=0;limb.releaseRoll=0;}
      if(pickingLadle){
        // Before contact the free hand follows the turning forearm. Limit the
        // rotation relative to that forearm until the pads arrive at the shaft.
        const jointTarget=looseHand.copy(rest.get(limb.hand).local).rotateTowards(limb.hand.quaternion,lerp(.70,Math.PI,object.closure));
        limb.hand.quaternion.copy(pickupHand.rotateTowards(jointTarget,6*dt));
      }
      const cupDigits=i===0 && object?.padDriven ? cupClosure(object,limb,dt) : null;
      if(i===0)state.cupReady=Boolean(cupDigits?.every(v=>v>=.998));
      for (const [jointIndex,f] of limb.fingers.entries()) {
        const digit=Math.floor(jointIndex/3),joint=jointIndex%3;
        const relaxed = lerp(lerp(.37,-.06,lapWeight),.85,handHold)*(1-.44*handReach);
        let flex = relaxed;
        if(options.fixture && i===reachIndex){
          const finger=Math.floor(jointIndex/3);
          const pressing=options.fixture==='press';
          const curl=finger===1 ? (pressing?.035:.46) : finger===0 ? (pressing?.42:.76) : pressing?.94:.85;
          flex=lerp(flex,curl,handReach);
        }
        f.bone.quaternion.copy(f.local).multiply(q.setFromAxisAngle(f.axis,f.amount*flex));
        if(study)f.bone.quaternion.copy(f.local);
        const closure=study ? study.closure : !options.fixture && (options.grip||0)*handReach;
        if(closure>0)f.bone.quaternion.slerp(limb.fist[jointIndex],fingerClosure('fist',digit,joint,closure));
        if(i===0 && handHold>0)f.bone.quaternion.slerp(limb.fits.tumbler.pose[jointIndex],handHold);
        if(grasp){
          // Open before contact. The tips close slightly after the knuckles.
          const open=cupDigits?object.amount:object.amount*(1-object.closure);
          f.bone.quaternion.slerp(f.local,open);
          const wrap=cupDigits?smoothstep(cupDigits[digit],.035*joint,1):fingerClosure(object.grasp,digit,joint,object.closure);
          f.bone.quaternion.slerp(grasp.pose[jointIndex],wrap);
          if(object.press && i===0 && jointIndex<3)
            f.bone.quaternion.slerp(limb.fits.remotePress.pose[jointIndex],object.press);
        }
      }
      if(operatingFixture){
        // Correct the solved wrist by the actual distal pad's residual. Keep
        // the articulated fingers and the wrist's world orientation intact.
        if(options.handleTurn){
          // Follow the actual lever/knob rotation from contact, including the
          // reverse stroke. Re-solve the arm about its skinned contact below.
          limb.hand.getWorldQuaternion(fixedHand);
          q.identity().slerp(options.handleTurn,handReach).multiply(fixedHand);
          limb.hand.parent.getWorldQuaternion(parentQ);
          limb.hand.quaternion.copy(parentQ.invert()).multiply(q);
        }
        limb.hand.updateWorldMatrix(true,true);
        skin.updateMatrixWorld(true);
        skin.getVertexPosition(limb.indexPad,padPoint).applyMatrix4(skin.matrixWorld).applyMatrix4(parentInverse);
        padTarget.copy(localTarget).sub(padPoint);
        limb.hand.getWorldQuaternion(fixedHand);
        modelPosition(limb.hand,limb.wrist).addScaledVector(padTarget,handReach);
        solve(limb.arm,limb.wrist,elbowGuide);
        limb.hand.parent.getWorldQuaternion(parentQ);
        limb.hand.quaternion.copy(parentQ.invert()).multiply(fixedHand);
        shareForearmRoll(limb,handReach,dt);
      }
      if(freeLap && lapWeight>.94 && riseLoad<.04 && handReach<.04){
        limb.lapClock-=dt;
        if(limb.lapClock<=0){
          limb.lapClock=.075;limb.arm.first.updateWorldMatrix(true,true);
          const clearance=limb.lapSupport.gap(parentInverse);
          const lowest=Math.min(clearance.palm,clearance.fingers);
          if(Number.isFinite(lowest))limb.lapLift=clamp(limb.lapLift+clamp(.001-lowest,-.008,.008),-.055,.060);
          if(Number.isFinite(clearance.palm+clearance.fingers))
            limb.lapTilt=clamp(limb.lapTilt+clamp((clearance.palm+.002-clearance.fingers)*3.5,-.075,.075),-.57,.48);
        }
      }
    }
    previousSpeed=speed;
    state.groundMid=(limbs[0].groundY+limbs[1].groundY)/2;
    state.blinkTime -= dt;
    state.blinkAge += dt;
    if (state.blinkTime<=0 && (!options.preciseContact || state.blinkTime<-.32)) {
      state.blinkAge = 0;
      state.blinkTime = 3.4+.65*Math.sin(state.clock*1.3);
    }
    // A quick downstroke reaches full closure before the slower reopening.
    const blink = smoothstep(state.blinkAge,0,.060)*(1-smoothstep(state.blinkAge,.083,.215));
    for (const mesh of faceParts) {
      const map = mesh.morphTargetDictionary, weights = mesh.morphTargetInfluences;
      weights[map.Blink] = blink;
      if (map.Focus!==undefined) weights[map.Focus] = Math.max(state.reach*.25,state.attention*.16);
      if (map.Warmth!==undefined) weights[map.Warmth] = sit*.12;
      if (map.LookLeft!==undefined) {
        // A small ocular lead is gradually handed to the head and neck.
        const ocularYaw=gazeYaw+state.attention*.42*(clamp(options.lookYaw||0,-.72,.72)-state.lookYaw);
        const ocularPitch=gazePitch+state.attention*.50*(clamp(options.lookPitch||0,-.45,.52)-state.lookPitch);
        weights[map.LookLeft] = clamp(ocularYaw*1.7,0,1)*(1-blink);
        weights[map.LookRight] = clamp(-ocularYaw*1.7,0,1)*(1-blink);
        weights[map.LookDown] = clamp(ocularPitch*1.7,0,1)*(1-blink);
      }
    }
    costume.updateWorldMatrix(true,true);
    skin.updateMatrixWorld(true);
    for(const limb of limbs)limb.leg.last.getWorldPosition(limb.lastFoot);
    state.eyeHeight=getEyePosition(temp).applyMatrix4(parentInverse).y;
  }

  // The two skin landmarks ride the lids. Skin their rest positions to the
  // moving head so closing the lids never moves the camera or gaze origin.
  function getEyePosition(result) {
    const [left,right] = anatomy.eyes;
    const restPositions = skin.geometry.attributes.position;
    skin.applyBoneTransform(left,result.fromBufferAttribute(restPositions,left));
    skin.applyBoneTransform(right,otherEye.fromBufferAttribute(restPositions,right));
    return result.lerp(otherEye,.5).applyMatrix4(skin.matrixWorld);
  }

  function getHandPosition(result, leftHand=false) {
    const limb = limbs[leftHand ? 1 : 0];
    limb.hand.getWorldPosition(result);
    limb.middle.getWorldPosition(target);
    return result.lerp(target,.72);
  }
  function getIndexPad(result,left=false) {
    return skin.getVertexPosition(limbs[left?1:0].indexPad,result).applyMatrix4(skin.matrixWorld);
  }
  function getRemoteThumbPad(result) {
    // Vertex on the distal thumb pad fitted to the power key of the apartment remote.
    return skin.getVertexPosition(7626,result).applyMatrix4(skin.matrixWorld);
  }
  function getObjectSocket(grip,index,position,frame) {
    const limb=limbs[index];
    limb.hand.getWorldQuaternion(frame).multiply(limb.bindHandInverse).multiply(limb.gripToBind);
    limb.hand.getWorldPosition(position);
    return position.add(temp.copy(limb.fits[grip.grasp].center).applyQuaternion(frame));
  }
  function getObjectPose(grip,position,rotation) {
    getObjectSocket(grip,0,position,rotation);
    rotation.multiply(scratchQ.copy(grip.frame).invert());
    position.sub(temp.copy(grip.sockets[0]).applyQuaternion(rotation));
  }
  function getCupPose(position,rotation) {
    getHandPosition(position);
    cupAxis.copy(right).applyQuaternion(rootQ);
    gripHand.hand.getWorldQuaternion(handWorldRotation);
    temp.copy(palmToCupLocal).applyQuaternion(handWorldRotation);
    position.addScaledVector(temp,state.hold).addScaledVector(cupAxis,cupOffset*(1-state.hold));
    rotation.copy(handWorldRotation).multiply(gripHand.bindHandInverse).multiply(gripHand.gripToBind);
  }
  function reset() {
    Object.assign(state,{clock:0,breathPhase:0,attention:0,phase:.005,walk:0,turn:0,sitting:0,reach:0,crouch:0,lowGrip:0,lookYaw:0,lookPitch:0,hold:0,blinkTime:2.7,blinkAge:1});
    feetAnchored=false;hasReachTarget=false;previousSpeed=0;state.groundMid=0;state.turnDrop=0;
    approachingLadle=false;
    for(const limb of limbs){limb.groundY=0;limb.lockedStance=false;limb.braking=false;limb.trackInset=0;limb.takeoffInset=0;limb.roll=0;limb.twistAngle=null;limb.rollAmount=0;limb.releaseRoll=0;limb.lapLift=0;limb.lapTilt=0;limb.lapClock=0;}
    direction.set(0,0,1); hasPosition=false; reachIndex=0;
    update(0,{});
  }
  reset();
  return {root,update,reset,measureJoints,getHandPosition,getIndexPad,getRemoteThumbPad,getCupPose,getObjectSocket,getObjectPose,getEyePosition,hasGripSupport,state};
}

// Read the visible skin and prop only when requested by a QA client.
export function measureTumblerGrip(skin, center, rotation) {
  const {skinIndex}=skin.geometry.attributes;
  const names=skin.skeleton.bones.map(b=>b.name.replace(/^mixamorig:?/,''));
  const p=vector(), inverse=rotation.clone().invert(), pads=new Map();
  let penetration=0;
  for(let i=0;i<skinIndex.count;i++){
    const bone=names[skinIndex.getX(i)];
    if(!bone.startsWith('RightHand'))continue;
    skin.getVertexPosition(i,p).applyMatrix4(skin.matrixWorld).sub(center).applyQuaternion(inverse);
    if(p.y<-.055 || p.y>.052)continue;
    // The straight outer wall tapers from 31 to 37 mm between these elevations.
    const radius=.031+.006*(p.y+.055)/.107;
    const gap=Math.hypot(p.x,p.z)-radius;
    penetration=Math.max(penetration,-gap);
    const name=bone.slice('RightHand'.length)||'Palm';
    if(!pads.has(name)||gap<pads.get(name).gap)pads.set(name,{gap,angle:Math.atan2(p.x,p.z)});
  }
  const padNames=['Palm','Thumb3','Index3','Middle3','Ring3','Pinky3'];
  const padError=Math.max(...padNames.map(n=>Math.abs(pads.get(n)?.gap??Infinity)));
  let opposition=0;
  if(['Thumb3','Index3','Middle3'].every(n=>pads.has(n))){
    opposition=Math.min(...['Index3','Middle3'].map(n=>
      Math.acos(Math.cos(pads.get(n).angle-pads.get('Thumb3').angle))*180/Math.PI));
  }
  const digitGapsMm=padNames.slice(1).map(n=>pads.has(n)?1000*pads.get(n).gap:null);
  return {padErrorMm:padError*1000,penetrationMm:penetration*1000,oppositionDeg:opposition,digitGapsMm};
}

async function applyClosedLids(skin,parser) {
  const settings=skin.material.userData.closedLids;
  if(!settings)return;
  const map=await parser.getDependency('texture',settings.texture);
  map.colorSpace=THREE.SRGBColorSpace;
  const rect=new THREE.Vector4(...settings.uvRect);
  const weight={value:0};
  const material=skin.material;
  material.onBeforeCompile=shader=>{
    shader.uniforms.ariLidMap={value:map};
    shader.uniforms.ariLidRect={value:rect};
    shader.uniforms.ariLidWeight=weight;
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>',`
      #include <common>
      uniform sampler2D ariLidMap;
      uniform vec4 ariLidRect;
      uniform float ariLidWeight;
    `).replace('#include <map_fragment>',`
      #include <map_fragment>
      vec2 lidUV=(vMapUv-ariLidRect.xy)/ariLidRect.zw;
      if(ariLidWeight>0.0 && all(greaterThanEqual(lidUV,vec2(0.0))) && all(lessThanEqual(lidUV,vec2(1.0)))){
        vec4 lids=texture2D(ariLidMap,lidUV);
        diffuseColor.rgb=mix(diffuseColor.rgb,lids.rgb,ariLidWeight*lids.a);
      }
    `);
  };
  skin.onBeforeRender=()=>{
    weight.value=THREE.MathUtils.smoothstep(skin.morphTargetInfluences[skin.morphTargetDictionary.Blink],.30,.94);
  };
}

export const legacyEyeSurfaces = ['AriEyes', 'AriLidRims'];

export async function createAri() {
  const modelURL = new URL('./ari.glb', import.meta.url);
  const revision = new URL(import.meta.url).searchParams.get('model');
  if (revision) modelURL.searchParams.set('v', revision);
  const model = await new GLTFLoader().loadAsync(modelURL.href);
  const root = new THREE.Group();
  root.name = 'Ari Kale';
  root.add(model.scene);
  const skin = model.scene.getObjectByName('Skin');
  if (!skin?.isSkinnedMesh || skin.skeleton.bones.length!==52) throw Error('Ari’s purchased skeleton could not be loaded.');
  if (!skin.userData.anatomy) throw Error('This build needs the 5 ft 8 in Ari model. Rebuild character/ari.glb with character/build_character.py.');
  await applyClosedLids(skin,model.parser);
  // Earlier PR builds include opaque overlays in front of the photographed eyes.
  for (const name of legacyEyeSurfaces) model.scene.getObjectByName(name)?.removeFromParent();
  finishMaterials(model.scene);
  return createMotion(root,skin);
}
