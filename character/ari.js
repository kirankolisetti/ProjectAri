import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const tau = Math.PI * 2;
const right = new THREE.Vector3(1, 0, 0);
const vector = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const quaternion = () => new THREE.Quaternion();
const damp = (a, b, rate, dt) => lerp(a, b, 1 - Math.exp(-rate * dt));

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

function dress(root, portrait) {
  const textile = cottonWeave();
  // glTF texture coordinates start at the upper edge of the image.
  portrait.flipY = false;
  portrait.colorSpace = THREE.SRGBColorSpace;
  const garmentPhoto = portrait.clone();
  garmentPhoto.channel = 1;
  garmentPhoto.needsUpdate = true;
  root.traverse(part => {
    if (!part.isSkinnedMesh) return;
    part.castShadow = part.receiveShadow = true;
    part.frustumCulled = false;
    if (part.name === 'AriHead' || part.name === 'AriFeatures') {
      part.material.map = portrait;
      part.material.onBeforeCompile = shader => {
        shader.uniforms.ariSkin = { value: new THREE.Color(0xaa7455) };
        shader.fragmentShader = 'uniform vec3 ariSkin;\n' + shader.fragmentShader;
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <map_fragment>', 'diffuseColor.rgb *= mix(ariSkin, texture2D(map, vMapUv).rgb, vColor.r);')
          .replace('#include <color_fragment>', '');
      };
      part.material.customProgramCacheKey = () => 'ari-portrait-wrap-1';
      part.material.needsUpdate = true;
    } else if (/Cotton|Hem|Cuff|Crew/.test(part.name)) {
      const trousers = /Trouser/.test(part.name);
      part.material.map = garmentPhoto;
      part.material.onBeforeCompile = shader => {
        shader.uniforms.fabricLuma = { value: trousers ? .045 : .072 };
        shader.fragmentShader = 'uniform float fabricLuma;\n' + shader.fragmentShader;
        shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', [
          'vec3 fabric = texture2D(map, vMapUv).rgb;',
          'float fold = clamp(dot(fabric,vec3(.21,.72,.07)) / fabricLuma,.49,1.62);',
          'diffuseColor.rgb *= mix(1.0,fold,vColor.g) * vColor.r;'
        ].join('\n')).replace('#include <color_fragment>', '');
      };
      part.material.customProgramCacheKey = () => trousers ? 'ari-twill-1' : 'ari-cotton-1';
      part.material.bumpMap = textile;
      part.material.bumpScale = .0012;
      part.material.needsUpdate = true;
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
  const hips = named.Hips;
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

  // Sample each bare sole in the original bind pose. The contact height changes as
  // Ari rolls from heel to toes; the ankle pivot itself never sits on the tile.
  function soleHeights(ankle, sign) {
    const foot = rest.get(ankle).position, positions = skin.geometry.attributes.position;
    const offsets = [];
    for (let i=0; i<positions.count; i++) {
      if (positions.getY(i)<.060 && positions.getX(i)*sign>0) {
        offsets.push([positions.getY(i)-foot.y, positions.getZ(i)-foot.z]);
      }
    }
    return Array.from({length:61}, (_,i) => {
      const pitch = (i-25)*.01;
      return -Math.min(...offsets.map(([y,z])=>y*Math.cos(pitch)-z*Math.sin(pitch)));
    });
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
      const bone = named[side+'Hand'+finger+n];
      return { bone, local: rest.get(bone).local,
        axis: curlAxis.clone().applyQuaternion(rest.get(bone).rotation.clone().invert()),
        amount: [.56,.78,.44][n-1] * (f === 0 ? .42 : 1) };
    }));
    return { s, side, hand, middle, fingers, sole: soleHeights(named[side+'Foot'],s), toe: named[side+'ToeBase'],
      palmLength:.72*rest.get(hand).position.distanceTo(rest.get(middle).position),
      leg: chain(named[side+'UpLeg'], named[side+'Leg'], named[side+'Foot']),
      arm: chain(named[side+'Arm'], named[side+'ForeArm'], hand),
      legPole: vector(s*.04,0,1), elbowPole: vector(s*.45,-.42,-.8),
      ankle: vector(), wrist: vector(), sitAnkle: vector(), sitWrist: vector(), wristDirection: vector() };
  });
  const faceParts = [];
  root.traverse(mesh => { if (mesh.morphTargetDictionary) faceParts.push(mesh); });
  const state = { clock: 0, phase: .005, walk: 0, sitting: 0, reach: 0, hold: 0, blinkTime: 2.7, blinkAge: 1 };
  const target = vector(), localTarget = vector(), direction = vector(0,0,1), previous = vector();
  const worldPos = vector(), deltaMove = vector(), inverseQ = quaternion(), q = quaternion(), euler = new THREE.Euler(0,0,0,'YXZ');
  const lipMesh = root.getObjectByName('AriFeatures');
  const lip = vector(), rim = vector(), sipWrist = vector(), cupAxis = vector();
  const sipFingers = vector(.65,.73,.19).normalize();
  const sipElbowPole = vector(-.84,-1.50,.14), elbowGuide = vector();
  let cupTilt = 0, cupOffset = 0;
  let hasPosition = false;
  const head = named.Head;

  function update(dt, options = {}) {
    dt = clamp(dt || 0, 0, .075);
    const speed = clamp(Math.abs(options.speed || 0), 0, 3.2);
    const seated = clamp(Number(options.seated) || 0, 0, 1);
    const reach = clamp(Number(options.reach) || 0, 0, 1);
    const sip = options.holding ? clamp(Number(options.sip)||0,0,1) : 0;
    const lift = smoothstep(sip,0,.80), tip = smoothstep(sip,.64,1);
    cupTilt = -.70*tip;
    cupOffset = .028*lift;
    state.clock += dt;
    state.sitting = damp(state.sitting, seated, 7, dt);
    state.reach = damp(state.reach, reach, 16, dt);
    state.hold = damp(state.hold, options.holding ? 1 : 0, 9, dt);
    state.walk = damp(state.walk, smoothstep(speed, .025, .92) * (1-seated), speed > .05 ? 9 : 12, dt);
    const fullStride = lerp(.84, 1.40, smoothstep(speed, .7, 2.55));
    // Shorter steps at creep speed. A stance foot must cover exactly the
    // distance the body travels in its cycle, independent of upper-body sway.
    const stride = Math.min(fullStride, speed * 1.25); // At most 1.25 s per walking cycle.
    const legWeight = stride / fullStride;
    if (stride > 0) state.phase = (state.phase + dt * speed / stride) % 1;
    root.updateWorldMatrix(true, false);
    parentInverse.copy(root.matrixWorld).invert();
    root.getWorldQuaternion(rootQ);
    root.getWorldPosition(worldPos);
    if (hasPosition) {
      deltaMove.subVectors(worldPos, previous).applyQuaternion(inverseQ.copy(rootQ).invert());
      deltaMove.y = 0;
      if (deltaMove.lengthSq() > 1e-8 && deltaMove.lengthSq() < .08 && speed > .05) {
        direction.lerp(deltaMove.normalize(), 1-Math.exp(-16*dt)).normalize();
      }
    }
    previous.copy(worldPos); hasPosition = true;
    const p = state.phase*tau, moving = state.walk, sit = state.sitting;
    const seatHeight = Number.isFinite(options.seatHeight) ? options.seatHeight : .46;
    const breath = Math.sin(state.clock*1.71);
    const lowTarget = options.reachTarget?.isVector3
      ? 1-smoothstep(options.reachTarget.y-worldPos.y,.10,1.22) : 0;
    const crouch = lowTarget*state.reach*(1-sit);
    const turn = clamp(Number(options.turnRate) || 0,-3,3) / 3;
    const sway = -Math.cos(p-.1)*moving;
    const thighHeight = lerp(.977 - .038*smoothstep(speed,1.15,2.32) + .010 * Math.cos(2*p-.5)*moving + breath*.0018, seatHeight + .184, sit) - .581*crouch;
    hipXYZ.set(.021*sway*(1-sit) + .012*turn, thighHeight, lerp(.025, -.056, sit) + .013*moving - .125*crouch);
    hips.position.copy(hipXYZ).applyMatrix4(hipParentRest);
    const hipYaw = .072*Math.sin(p)*moving;
    rotate(hips, q.setFromEuler(euler.set(.016*moving+.55*crouch, hipYaw, .025*sway+.013*turn,'YXZ')));
    const bend = .036*moving + sit*.072 + state.reach*.049 + 1.20*crouch;
    for (const [index,bone] of [named.Spine,named.Spine1,named.Spine2].entries()) {
      const twist = (index-1)*(-.040*Math.sin(p)*moving + .05*turn);
      rotate(bone, q.setFromEuler(euler.set(bend + (index+1)*breath*.0026, twist, -.009*sway,'YXZ')));
    }
    let gazeYaw = Math.sin(state.clock*.63)*.037-.05*lift;
    let gazePitch = .009*breath + .12*Math.sin(Math.PI*lift) - .10*tip;
    if (options.reachTarget?.isVector3) {
      localTarget.copy(options.reachTarget).applyMatrix4(parentInverse);
      const eye = modelPosition(head,target);
      target.subVectors(localTarget, eye);
      gazeYaw += clamp(Math.atan2(target.x,target.z),-.64,.64)*state.reach;
      gazePitch += clamp(-Math.atan2(target.y,Math.hypot(target.x,target.z)),-.3,.42)*state.reach;
    }
    rotate(named.Neck, q.setFromEuler(headEuler.set(gazePitch*.4,gazeYaw*.4,0,'YXZ')));
    rotate(head, q.setFromEuler(headEuler.set(gazePitch+.014*Math.sin(p)*moving+.42*crouch,gazeYaw+.085*turn,-.012*sway,'YXZ')));
    if(sip>0){
      // This vertex is the center of the fitted lower lip. The 38 mm rim rolls
      // around it after the lift finishes, keeping the glass outside the face.
      head.updateWorldMatrix(true,false);
      lipMesh.parent.updateWorldMatrix(true,false);
      lipMesh.updateMatrixWorld(true);
      lipMesh.getVertexPosition(1442,lip).applyMatrix4(lipMesh.matrixWorld).applyMatrix4(parentInverse);
      rim.set(0,.059,-.038).applyAxisAngle(right,cupTilt);
      sipWrist.copy(lip).sub(rim).addScaledVector(sipFingers,-limbs[0].palmLength);
      sipWrist.x -= .028;
      sipWrist.z += .003;
    }

    for (let i = 0; i<limbs.length; i++) {
      const limb = limbs[i], sign = limb.s;
      const phase = (state.phase+i*.5)%1;
      const support = .59;
      let offset, footLift = 0, pitch = 0;
      if (phase <= support) {
        const t = phase/support;
        offset = (.5-t)*support*stride;
        pitch = -.13*(1-smoothstep(t,0,.25)) + .20*smoothstep(t,.70,1);
      } else {
        const t = (phase-support)/(1-support);
        // Smooth acceleration through toe-off and a quiet heel-first landing.
        const step = t*t*(3-2*t);
        offset = (step-.5)*support*stride;
        footLift = .091*Math.pow(Math.sin(Math.PI*t),1.3);
        pitch = .20*(1-t)-.13*t+.12*Math.sin(Math.PI*t);
      }
      const sidestep = .008*Math.sin(phase*tau)*moving;
      const angle = pitch*legWeight*(1-sit);
      const slot = clamp(25+angle*100,0,59.999);
      const lo = Math.floor(slot);
      const soleHeight = lerp(limb.sole[lo],limb.sole[lo+1],slot-lo)+.0009;
      limb.ankle.set(sign*(.112+sidestep), soleHeight + footLift*legWeight, i===0 ? .006 : -.018)
        .addScaledVector(direction, offset);
      limb.sitAnkle.set(sign*.132, .103, .321 + .018*i);
      limb.ankle.lerp(limb.sitAnkle, sit);
      solve(limb.leg, limb.ankle, limb.legPole);
      rotate(limb.leg.last, q.setFromAxisAngle(right,angle));
      limb.toe.quaternion.copy(rest.get(limb.toe).local);

      const swing = -Math.cos(phase*tau)*.183*moving;
      limb.wrist.set(sign*(.235+.018*moving), .891 + .034*Math.abs(swing), .102+swing);
      limb.sitWrist.set(sign*.151, seatHeight+.180, .282-.02*i);
      limb.wrist.lerp(limb.sitWrist,sit);
      limb.wrist.y -= crouch*.48;
      limb.wrist.z += crouch*.10;
      let engaged = 0;
      if (i===0) {
        if (state.hold>.001) {
          target.set(-.198,lerp(1.086,seatHeight+.35,sit),.304);
          limb.wrist.lerp(target,state.hold);
        }
        if(sip>0){
          limb.wrist.lerp(sipWrist,lift);
          // Bring the glass around the chin on the way up and down.
          limb.wrist.z+=.080*Math.sin(Math.PI*lift);
        }
        if (state.reach>.001) {
          target.set(-.205,lerp(1.06,seatHeight+.40,sit),.495);
          if (options.reachTarget?.isVector3) {
            target.copy(localTarget);
            target.z -= .083;  // The palm extends beyond the wrist pivot.
            target.y += .025;
          }
          limb.wrist.lerp(target,state.reach);
        }
        engaged = Math.max(state.reach,state.hold);
      }
      elbowGuide.copy(limb.elbowPole);
      if(i===0 && sip>0)elbowGuide.lerp(sipElbowPole,lift);
      solve(limb.arm,limb.wrist,elbowGuide);
      // An unoccupied hand follows the forearm with the knuckles below the wrist.
      limb.wristDirection.set(sign*.11,-.95,.22)
        .lerp(target.set(sign*.04,-.23,.97),Math.max(sit*.82,engaged)).normalize();
      if(i===0 && sip>0)limb.wristDirection.lerp(sipFingers,lift).normalize();
      aim(limb.hand,limb.middle,limb.wristDirection);
      for (const f of limb.fingers) {
        const relaxed = lerp(.37,.85,state.hold*(i===0 ? 1 : 0))*(1-.44*state.reach);
        const flex = i===0 ? lerp(relaxed,1.18,clamp(options.grip||0,0,1)*state.reach) : relaxed;
        f.bone.quaternion.copy(f.local).multiply(q.setFromAxisAngle(f.axis,f.amount*flex));
      }
    }
    state.blinkTime -= dt;
    state.blinkAge += dt;
    if (state.blinkTime<=0) {
      state.blinkAge = 0;
      state.blinkTime = 3.4+.65*Math.sin(state.clock*1.3);
    }
    const blink = state.blinkAge<.17 ? Math.pow(Math.sin(state.blinkAge/.17*Math.PI),1.25) : 0;
    for (const mesh of faceParts) {
      const map = mesh.morphTargetDictionary, weights = mesh.morphTargetInfluences;
      weights[map.Blink] = blink;
      if (map.Focus!==undefined) weights[map.Focus] = state.reach*.25;
      if (map.Warmth!==undefined) weights[map.Warmth] = sit*.12;
      if (map.LookLeft!==undefined) {
        weights[map.LookLeft] = clamp(gazeYaw*1.7,0,1);
        weights[map.LookRight] = clamp(-gazeYaw*1.7,0,1);
        weights[map.LookDown] = clamp(gazePitch*1.7,0,1);
      }
    }
    costume.updateWorldMatrix(true,true);
  }

  function getHandPosition(result) {
    const limb = limbs[0];
    limb.hand.getWorldPosition(result);
    limb.middle.getWorldPosition(target);
    return result.lerp(target,.72);
  }
  function getCupPose(position,rotation) {
    getHandPosition(position);
    cupAxis.copy(right).applyQuaternion(rootQ);
    position.addScaledVector(cupAxis,cupOffset);
    rotation.setFromAxisAngle(cupAxis,cupTilt);
  }
  update(0, {});
  return {root,update,getHandPosition,getCupPose,state};
}

export async function createAri() {
  const [model,portrait] = await Promise.all([
    new GLTFLoader().loadAsync(new URL('./ari.glb', import.meta.url).href),
    new THREE.TextureLoader().loadAsync(new URL('../assets/ari-reference.jpg',import.meta.url).href)
  ]);
  const root = new THREE.Group();
  root.name = 'Ari Kale';
  root.add(model.scene);
  const skin = model.scene.getObjectByName('Skin');
  if (!skin?.isSkinnedMesh || skin.skeleton.bones.length!==52) throw Error('Ari’s purchased skeleton could not be loaded.');
  dress(model.scene,portrait);
  return createMotion(root,skin);
}
