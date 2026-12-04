import * as T from 'three';
import {createAri} from './character/ari.js';
import {createRenderer, lightApartment} from './world/rendering.mjs';

const field = id => document.getElementById(id);
const controls = Object.fromEntries(['part','orbit','light','gaze','blink'].map(id => [id, field(id)]));
const gaze = {ahead: {}, left: {lookYaw: .35}, right: {lookYaw: -.35}, down: {lookPitch: .29}};

const portraits = {face: {drop: .034, distance: .80}, eyes: {drop: .004, distance: .35},
  neck: {drop: .115, distance: .76}};

async function start() {
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(33, 1, .035, 30);
  const display = createRenderer(field('view'));
  lightApartment(scene);
  const roomLights = scene.children.filter(o => o.isLight);
  const roomEnvironment = scene.environment;
  const studio = new T.Group();
  const key = new T.DirectionalLight(0xffffff, 2.8);
  studio.add(new T.HemisphereLight(0xffffff, 0xffffff, 1.05), key, key.target);
  scene.add(studio);
  scene.background = new T.Color(0x484e47);

  const ari = await createAri();
  scene.add(ari.root);
  ari.root.position.set(3.3, 0, 4.25);
  ari.root.rotation.y = Math.PI + .45;
  const skin = ari.root.getObjectByName('Skin');
  const headIndex = skin.skeleton.bones.findIndex(bone => bone.name.endsWith('Head'));
  const ears = {};
  for (const [name, sign] of [['left-ear', 1], ['right-ear', -1]]) {
    // Follow a fixed point in the head's bind space while Ari moves his neck.
    const center = new T.Vector3(sign*.087, 1.734, .035).multiplyScalar(skin.userData.anatomy.scale);
    ears[name] = {center: center.applyMatrix4(skin.skeleton.boneInverses[headIndex]), yaw: sign*90};
  }

  // Isolate the posed hand and wrist while sharing the game's live skeleton.
  ari.root.updateMatrixWorld(true);
  const jointInBind = name => {
    const i = skin.skeleton.bones.findIndex(b => b.name.endsWith(name));
    return new T.Vector3().setFromMatrixPosition(skin.skeleton.boneInverses[i].clone().invert());
  };
  const hands = {};
  const source = skin.geometry, vertex = new T.Vector3();
  for (const side of ['Left', 'Right']) {
    const wrist = jointInBind(side+'Hand'), tip = jointInBind(side+'HandMiddle3');
    const along = jointInBind(side+'HandMiddle1').sub(wrist).normalize();
    const across = jointInBind(side+'HandIndex1').sub(jointInBind(side+'HandPinky1'));
    across.addScaledVector(along, -across.dot(along)).normalize();
    const normal = along.clone().cross(across).multiplyScalar(side==='Left' ? 1 : -1);
    const radius = wrist.distanceTo(tip) + .055, centre = wrist.clone().lerp(tip, .60);
    const indices = [], positions = source.getAttribute('position');
    const inHand = Array.from({length: positions.count}, (_,i) =>
      vertex.fromBufferAttribute(positions, i).distanceToSquared(centre) < radius * radius);
    for (let i = 0; i < source.index.count; i += 3) {
      const a = source.index.getX(i), b = source.index.getX(i+1), c = source.index.getX(i+2);
      if (inHand[a] && inHand[b] && inHand[c]) indices.push(a,b,c);
    }
    const geometry = new T.BufferGeometry();
    for (const attr of ['position','normal','uv','skinIndex','skinWeight']) geometry.setAttribute(attr, source.getAttribute(attr));
    geometry.setIndex(indices);
    const mesh = new T.SkinnedMesh(geometry, skin.material);
    mesh.bind(skin.skeleton,skin.bindMatrix);
    mesh.frustumCulled=false;
    scene.add(mesh);
    const i=skin.skeleton.bones.findIndex(b=>b.name.endsWith(side+'Hand'));
    const local=skin.skeleton.boneInverses[i];
    hands[side] = {mesh,bone:skin.skeleton.bones[i],center:wrist.clone().addScaledVector(along,.098).applyMatrix4(local),
      up:along.negate().transformDirection(local), normal:normal.transformDirection(local)};
  }

  field('status').textContent = '';
  let last = 0;
  const target = new T.Vector3(), direction = new T.Vector3(), handUp = new T.Vector3(), handNormal = new T.Vector3();
  const neutralView=new T.Quaternion(), undoTurn=new T.Quaternion();
  const wristPoint=new T.Vector3(), elbowPoint=new T.Vector3();
  const study={side:'Right',closure:0,turn:0}, studyPose={handStudy:study};
  const closure=field('closure'),forearm=field('forearm');
  controls.part.onchange = () => {
    controls.orbit.value = ears[controls.part.value]?.yaw ?? (controls.part.value==='neck' ? 145 : 0);
    controls.gaze.disabled = controls.blink.disabled = Boolean(hands[controls.part.value]);
    closure.parentElement.hidden=forearm.parentElement.hidden=!hands[controls.part.value];
  };
  const initial = new URLSearchParams(location.search).get('view');
  if (Array.from(controls.part.options).some(option => option.value === initial)) controls.part.value = initial;
  controls.part.onchange();
  controls.blink.onclick = () => { ari.state.blinkTime = 0; };
  function frame(time) {
    const dt = last ? Math.min(.05, (time-last)/1000) : 1/60;
    last = time;
    const part = controls.part.value, hand = hands[part], angle = T.MathUtils.degToRad(Number(controls.orbit.value));
    const ear = ears[part];
    ari.root.visible = !hand;
    for (const partHand of Object.values(hands)) partHand.mesh.visible = partHand === hand;
    camera.aspect = display.resize();
    if (hand) {
      study.side=part;study.closure=Number(closure.value)/100;study.turn=T.MathUtils.degToRad(Number(forearm.value));
      ari.update(dt,studyPose);
      ari.root.updateMatrixWorld(true);
      skin.matrixWorld.decompose(hand.mesh.position,hand.mesh.quaternion,hand.mesh.scale);
      target.copy(hand.center).applyMatrix4(hand.bone.matrixWorld);
      // Leave the camera in the neutral forearm frame so a palm turn is visible.
      const axis=hand.bone.getWorldPosition(wristPoint).sub(hand.bone.parent.getWorldPosition(elbowPoint)).normalize();
      hand.bone.getWorldQuaternion(neutralView).premultiply(undoTurn.setFromAxisAngle(axis,-study.turn));
      handUp.copy(hand.up).applyQuaternion(neutralView);
      handNormal.copy(hand.normal).applyQuaternion(neutralView);
      direction.copy(handNormal).applyAxisAngle(handUp, angle);
      camera.up.copy(handUp);
      camera.near = .035; camera.far = 30;
      camera.position.copy(target).addScaledVector(direction, .44);
    } else {
      ari.update(dt, gaze[controls.gaze.value]);
      ari.root.updateMatrixWorld(true);
      if (ear) {
        target.copy(ear.center).applyMatrix4(skin.skeleton.bones[headIndex].matrixWorld);
      } else {
        ari.getEyePosition(target);
        target.y -= portraits[part].drop;
      }
      direction.set(Math.sin(angle), .005, Math.cos(angle)).applyQuaternion(ari.root.quaternion);
      camera.up.set(0, 1, 0);
      camera.near = .035; camera.far = 30;
      const distance = ear ? .235 : portraits[part].distance;
      const widthFactor = part==='eyes' ? Math.min(1, camera.aspect / .65) : 1;
      camera.position.copy(target).addScaledVector(direction, distance / widthFactor);
    }
    camera.lookAt(target);
    camera.updateProjectionMatrix();
    const light = controls.light.value, inRoom = light==='room';
    roomLights.forEach(o => { o.visible = inRoom; });
    scene.environment = inRoom ? roomEnvironment : null;
    studio.visible = !inRoom;
    if (!inRoom) {
      const yaw = light==='sweep' ? Math.sin(time*.00085)*1.04 : (light==='left' ? -.96 : .96);
      // Light the visible hand relative to its inspection plane. Face lighting
      // stays anchored to the character while the viewer orbits around it.
      if (hand) direction.copy(handNormal).applyAxisAngle(handUp, yaw+angle).addScaledVector(handUp, .42);
      else {
        const lightYaw = yaw + T.MathUtils.degToRad(ear?.yaw ?? 0);
        direction.set(Math.sin(lightYaw), .42, Math.cos(lightYaw)).applyQuaternion(ari.root.quaternion);
      }
      key.position.copy(target).addScaledVector(direction, 4);
      key.target.position.copy(target);
    }
    display.render(scene, camera);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
start().catch(error => { field('status').textContent = 'Ari could not load. '+error.message; });
