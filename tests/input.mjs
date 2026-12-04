import {seatContact,lapContact,armShirtOverlap} from './seat-contact.mjs';
// Run with Node 22.15+ using node tests/input.mjs. Set DOOR_TEST_HZ to
// 30, 60 (default) or 120 to repeat the door and cup measurements. The game, DOM event
// handlers, character rig, animation, geometry and simulation are production
// modules. Drawing, image decode, device events and the frame clock run locally.
import assert from 'node:assert/strict';
import { T, bootLocalGame, drawnScene, drawnCamera, element, infoButtons, snap, player, ui, event, press, tap, ticks } from './local-game.mjs';

await bootLocalGame();
function walk(x, z) {
  // Drive the four production key bindings using position feedback from the
  // read-only QA snapshot. Release early to allow for measured braking.
  for (let i = 0; i < 600; i++) {
    const p = player(), dx = x - p.x, dz = z - p.z;
    if (Math.hypot(dx, dz) < .055 && p.speed < .09) {
      for (const key of ['KeyA','KeyD','KeyW','KeyS']) press(key, false);
      return;
    }
    const sx = dx - Math.sign(p.vx) * p.vx ** 2 / 17, sz = dz - Math.sign(p.vz) * p.vz ** 2 / 17;
    press('KeyA', sx < -.027); press('KeyD', sx > .027);
    press('KeyW', sz < -.027); press('KeyS', sz > .027);
    ticks(1);
  }
  throw Error('Keyboard route blocked en route to ' + [x,z] + ' at ' + [player().x,player().z]);
}
const prompted = new Set();
function expectAction(id) {
  prompted.add(id);
  assert.equal(snap().action, id, 'At ' + [player().x,player().z] + ' prompt was ' + ui('prompt-text'));
  assert.ok(ui('prompt-text') && !element('interact').hidden, id + ' prompt is displayed');
}

const handBones = drawnScene.getObjectByName('Skin').skeleton.bones;
const gripBone = name => handBones.find(bone => bone.name.replace(/^mixamorig:?/, '') === name);
const palm = new T.Vector3(), finger = new T.Vector3();
function grip(left=false) {
  const side=left?'Left':'Right';
  gripBone(side+'Hand').getWorldPosition(palm);
  gripBone(side+'HandMiddle1').getWorldPosition(finger);
  return palm.lerp(finger,.72);
}

function assertArmsClearOfShirt(label) {
  const arms=armShirtOverlap(drawnScene.getObjectByName('Ari Kale'));
  for(const [side,arm] of Object.entries(arms)){
    assert.ok(arm.samples>2000 && arm.inside===0,label+' '+side+' forearm or hand enters shirt '+JSON.stringify(arm));
  }
}

function watchSeatTransfer(done) {
  for(let i=0;i<240;i++){
    ticks(1);
    if(i%6===0 && snap().seatAmount>.01)assertArmsClearOfShirt('Seat transfer at '+snap().seatAmount);
    if(done())return;
  }
  assert.fail('Seat transfer did not finish within four seconds');
}

function checkSeatContact(id) {
  const m=seatContact(drawnScene,drawnScene.getObjectByName('Ari Kale'),id);
  assertArmsClearOfShirt(id);
  const state=snap().support[id];
  assert.ok(m.seat.supported>0 && Math.abs(m.seat.gapMm)<6, id+' loaded seat '+JSON.stringify(m));
  assert.ok(id==='bed'?state.recline===0:Math.abs(m.back.gapMm)<7 && m.back.supported>0, id+' back contact '+JSON.stringify(m));
  assert.ok(state.compression>(id==='sofa'?.045:.030));
  const {points,sides}=window.apartmentQA.joints();
  const kneeSpread=points.LeftLeg[0]-points.RightLeg[0];
  const ankleSpread=points.LeftFoot[0]-points.RightFoot[0];
  assert.ok(kneeSpread>ankleSpread+.035, id+' knees stayed locked together');
  for(const arm of sides){
    assert.ok(arm.elbowFlex>50 && arm.elbowFlex<105 && arm.upperArmTilt<25, id+' reached for its lap');
  }
  assert.ok(window.apartmentQA.soles().every(foot=>foot.every(({point,floor})=>
    Math.abs(point[1]-floor)<.006)),id+' relaxed pose lost floor contact');
  for(const side of ['Right','Left']){
    const lap=lapContact(drawnScene.getObjectByName('Ari Kale'),side);
    const fingertips=['HandIndex3','HandMiddle3','HandRing3','HandPinky3'].map(n=>lap[n]).filter(Number.isFinite);
    const nearest=Math.min(...fingertips);
    console.log('Lap support',id,side,JSON.stringify(lap));
    assert.ok(lap.Hand!==null && Math.abs(lap.Hand)<8 && Math.abs(nearest)<9, id+' '+side+' unsupported palm or fingers');
  }
  console.log('PASS '+id+' loaded garment contact: '+JSON.stringify(m));
}

function assertDoorPose(name, open) {
  const leaf = drawnScene.getObjectByName(name + ' hinged leaf');
  assert.ok(leaf, name + ' 3D leaf missing');
  const angle = Math.abs(leaf.rotation.y);
  assert.ok(open ? angle < .05 : Math.abs(angle - Math.PI/2) < .02, name + ' leaf obstructed at ' + angle.toFixed(2) + ' radians with Ari at ' + [player().x, player().z]);
}
// Independently measure the actual visible knob and the same palm point used
// for tumbler pickup. Lock the near-side mesh at actuation, including while the
// leaf turns, so passing the hand through the door to the other knob cannot pass.
const doorHz = Number(process.env.DOOR_TEST_HZ || 60);
assert.ok([30, 60, 120].includes(doorHz), 'DOOR_TEST_HZ must be 30, 60 or 120');
function cycleDoor(id, name, open, side, carrying=false) {
  expectAction(id);
  assert.equal(snap().actions[id], !open);
  const leaf = drawnScene.getObjectByName(name + ' hinged leaf');
  const knobs = leaf.getObjectsByProperty('name', 'Door knob');
  assert.equal(knobs.length, 2);
  const knobPosition = new T.Vector3(), startKnob = new T.Vector3();
  let contactFrame, knob, initialGap, gap100ms, maxGap = 0, travel = 0;
  let recoveryX;
  const checkRecovery = id === 'bed-door' && open && side === 'hall';
  tap('KeyE');
  for (let frame = 0; frame < 4 * doorHz; frame++) {
    ticks(1, doorHz);
    if (contactFrame === undefined && snap().actions[id] === open) {
      contactFrame = frame;
      const p = player(), stance = new T.Vector3(p.x, 1, p.z);
      knob = knobs.reduce((a, b) =>
        a.getWorldPosition(knobPosition).distanceToSquared(stance) <
        b.getWorldPosition(knobPosition).distanceToSquared(stance) ? a : b);
      knob.getWorldPosition(startKnob);
      initialGap = grip(carrying).distanceTo(startKnob);
    }
    if (contactFrame === undefined) continue;
    const elapsed = frame - contactFrame;
    if (elapsed <= doorHz * 7 / 30) {
      knob.getWorldPosition(knobPosition);
      const gap = grip(carrying).distanceTo(knobPosition);
      maxGap = Math.max(maxGap, gap);
      if (elapsed === doorHz / 10) gap100ms = gap;
      if (elapsed === doorHz * 7 / 30) travel = startKnob.distanceTo(knobPosition);
    }
    if(carrying){
      assert.ok(snap().held,'Operating a door must retain the tumbler');
      assert.ok(grip().distanceTo(cupVisual.position)<.065,'Occupied hand lost the cup at '+id+' '+side+' gap='+grip().distanceTo(cupVisual.position)+' m at '+frame+' '+[player().x,player().z]);
    }
    // Ask for ordinary movement just after the short grip, while the door
    // continues opening. Do not wait for the door's automatic retreat to end.
    if (checkRecovery && elapsed === doorHz * .3) {
      recoveryX = player().x;
      press('KeyA', true);
    }
    if (checkRecovery && elapsed === doorHz * .5) {
      press('KeyA', false);
      assert.ok(player().x < recoveryX - .08, 'Manual steering did not resume after releasing the knob');
    }
  }
  const label = name + (carrying?' with cup':'') + ', ' + side + ' ' + (open ? 'open' : 'close');
  assert.notEqual(contactFrame, undefined, 'Failed to actuate ' + label);
  assertDoorPose(name, open);
  const cm = value => (value * 100).toFixed(1);
  console.log(label + ': palm to knob center at actuation/+100ms/max(0–233ms) ' +
    [initialGap, gap100ms, maxGap].map(cm).join('/') + ' cm, knob travel ' + cm(travel) + ' cm');
  assert.ok(travel > .04, 'Knob must actually move during grip: ' + label);
  // Door knob radii are 3.2–3.4 cm. The palm marker must remain within
  // the knob radius plus 1.5 cm. This proxy measures attachment, not finger deformation.
  assert.ok(maxGap <= .049, 'Palm lost the moving near-side knob: ' + label + ' ' + cm(maxGap) + ' cm');
}
function cycleFromInside(id, name, z) {
  for (const isOpen of [false,true]) {
    walk(5.80,z);
    cycleDoor(id, name, isOpen, 'room');
    assert.ok(player().x > 5.20,'Door action kept Ari on the original room side');
  }
}
function useToggle(id, expected) {
  expectAction(id);
  tap('KeyE'); ticks(240);
  assert.equal(snap().actions[id], expected, 'Failed E toggle for ' + id + ' at ' + [player().x,player().z] + ': ' + ui('toast'));
}
assert.equal(snap().state, 'ready');
assert.equal(snap().bones, 52);
element('start').dispatchEvent(new Event('click'));
ticks(3);
assert.equal(snap().state, 'playing');
// Slight diagonal corrections on a forward walk must not throw the skull left and right.
{
  const head=gripBone('Head'), forward=new T.Vector3(), orientation=new T.Quaternion();
  const from=player();
  let lastYaw, lastStep=0, peakReversal=0;
  press('KeyW',true);
  for(let frame=0;frame<1.5*doorHz;frame++){
    const t=frame/doorHz;
    press('KeyD',t>=.25 && Math.floor((t-.25)*30+1e-8)%2===0);
    ticks(1,doorHz);
    forward.set(0,0,1).applyQuaternion(head.getWorldQuaternion(orientation));
    const yaw=Math.atan2(forward.x,forward.z);
    if(lastYaw!==undefined){
      const step=Math.atan2(Math.sin(yaw-lastYaw),Math.cos(yaw-lastYaw));
      if(step*lastStep<0)peakReversal=Math.max(peakReversal,Math.min(Math.abs(step),Math.abs(lastStep)));
      lastStep=step;
    }
    lastYaw=yaw;
  }
  press('KeyW',false);press('KeyD',false);
  assert.ok(Math.hypot(player().x-from.x,player().z-from.z)>.7,'Steering test must walk across the room');
  assert.ok(T.MathUtils.radToDeg(peakReversal)*doorHz<90,'Rapid opposing head turns during a walk at '+doorHz+' Hz');
  console.log('PASS walking head stability during alternating keyboard corrections at '+doorHz+' Hz');
  tap('Escape');element('reset').click();ticks(3);
}
// A momentary eye inspection should follow the character in either camera
// mode and restore that same mode on the very first released frame.
for(const fov of [56,67]){
  if(fov===67){tap('KeyC');ticks(1);}
  press('KeyV',true);ticks(1);
  const eyes=new T.Vector3().fromArray(window.apartmentQA.pose().eyes);
  const inFront=drawnCamera.position.clone().sub(eyes);
  const forward=new T.Vector3(0,0,1).applyQuaternion(drawnScene.getObjectByName('Ari Kale').quaternion);
  assert.ok(inFront.length()<.50 && inFront.normalize().dot(forward)>.98);
  assert.ok(Math.abs(drawnCamera.fov-24)<.001 && snap().ariVisible);
  press('KeyV',false);ticks(1);
  assert.equal(drawnCamera.fov,fov);
  assert.equal(snap().ariVisible,fov===56);
}
tap('KeyC');ticks(1);
tap('Escape'); assert.equal(snap().state, 'paused');
const pausedPosition = player();
press('KeyW', true); ticks(16); press('KeyW', false);
assert.deepEqual(player(), pausedPosition);
tap('Escape'); ticks(1); assert.equal(snap().state, 'playing');
console.log('PASS Start button, camera C, Escape pause and resume, 52-bone player');

// Align the camera once with an ordinary drag so WASD addresses world axes.
const canvas = element('view');
event(canvas, 'pointerdown', { pointerId:1, clientX:0, clientY:0, button:0 });
event(canvas, 'pointermove', { pointerId:1, clientX:90, clientY:0 });
event(canvas, 'pointerup', { pointerId:1 });
walk(2.65,3.49); walk(1.45,3.53); walk(1.36,3.21);
expectAction('sofa'); tap('KeyE'); watchSeatTransfer(()=>snap().seatAmount===1);
assert.equal(snap().seat, 'sofa'); assert.equal(snap().seatAmount, 1);
assert.equal(ui('prompt-text'), 'Stand up');
ticks(85);checkSeatContact('sofa');
tap('KeyE'); watchSeatTransfer(()=>!snap().seat); assert.equal(snap().seat, undefined);
console.log('PASS E auto-approach to sofa, full seated pose, E stand');

walk(1.36,1.00); walk(2.42,.69);
useToggle('living-fan',false);
walk(3.94,1.28); useToggle('television',true);
console.log('PASS E toggles living-room fan and television');
walk(4.39,3.35);
expectAction('bed-door');
const openLeaf = drawnScene.getObjectByName('Bedroom door hinged leaf');
const startAngle = openLeaf.rotation.y, startX = player().x;
tap('KeyE'); ticks(1);
press('KeyA', true); ticks(18); press('KeyA', false); ticks(100);
assert.equal(snap().actions['bed-door'], true, 'Steering away cancels the approach before contact');
assert.equal(openLeaf.rotation.y, startAngle, 'Cancelled reach should leave the leaf still');
assert.ok(player().x < startX - .12, 'Steering away immediately returns manual movement');
walk(4.39,3.35);
cycleDoor('bed-door', 'Bedroom door', false, 'hall');
cycleDoor('bed-door', 'Bedroom door', true, 'hall');
walk(5.68,3.35); assert.equal(snap().room,'bedroom');
walk(5.50,2.45); useToggle('bed-fan',false);
walk(5.90,1.92); expectAction('bed'); tap('KeyE'); watchSeatTransfer(()=>snap().seatAmount===1);
assert.equal(snap().seat,'bed'); assert.equal(snap().seatAmount,1);
ticks(65);checkSeatContact('bed');
tap('KeyE'); watchSeatTransfer(()=>!snap().seat); assert.equal(snap().seat,undefined);
walk(5.93,1.23); useToggle('bedside-lamp',false);
console.log('PASS E toggles bedroom fan/lamp, sits on bed and stands');
walk(5.77,3.35); cycleFromInside('bed-door','Bedroom door',3.35); walk(4.45,3.35);
console.log('PASS E closes/reopens bedroom door from both sides, physical leaf angle and passage verified');

walk(4.42,5.55);
cycleDoor('bath-door', 'Bathroom door', false, 'hall');
cycleDoor('bath-door', 'Bathroom door', true, 'hall');
walk(5.70,5.55); assert.equal(snap().room,'bathroom');
walk(6.23,5.41); useToggle('basin-tap',true);
walk(7.42,5.58); walk(8.37,5.51); useToggle('shower',true);
assert.ok(player().grounded && player().y>.06);
walk(7.55,5.62); walk(6.15,5.58); cycleFromInside('bath-door','Bathroom door',5.55); walk(4.43,5.55);
console.log('PASS E closes/reopens bathroom door from both sides, runs basin and shower, steps down from tray');
walk(3.15,5.65); walk(3.16,6.43); walk(1.66,6.44);
expectAction('tumbler'); tap('KeyE');
const cupVisual = drawnScene.getObjectByName('Steel water tumbler');
const initialCup = cupVisual.position.clone();
let grabDistance = Infinity;
for (let i = 0; i < 220; i++) {
  const wasHeld = snap().held; ticks(1);
  if (!wasHeld && snap().held) grabDistance = grip().distanceTo(initialCup);
}
assert.ok(snap().held, 'E pickup failed at ' + [player().x,player().z] + ', last toast: ' + ui('toast'));
assert.ok(grabDistance < .06, 'Grip-to-cup gap ' + grabDistance.toFixed(3) + ' m');
assert.equal(ui('prompt-text'),'Release steel tumbler');
walk(3.25,6.40); walk(3.65,6.44); walk(3.65,7.52);
assert.equal(snap().room,'kitchen'); assert.ok(snap().held);
walk(2.32,7.8); tap('KeyE'); ticks(240);
assert.equal(snap().held,false);
assert.ok(snap().tumblerHeight < .08 && snap().tumblerHeight > .025, 'Released cup settles on kitchen floor');
console.log('PASS E reaches for drinking tumbler, grip gap ' + (grabDistance*100).toFixed(1) + ' cm, carry and E release');

const droppedCup = cupVisual.position.clone();
expectAction('tumbler'); tap('KeyE');
let floorGrabDistance = Infinity;
for (let i = 0; i < 220; i++) {
  const wasHeld = snap().held; ticks(1);
  if (!wasHeld && snap().held) floorGrabDistance = grip().distanceTo(droppedCup);
}
assert.ok(snap().held,'E re-picks tumbler from floor: '+ui('toast'));
assert.ok(floorGrabDistance < .08, 'Low reach gap ' + floorGrabDistance.toFixed(3) + ' m');
tap('KeyE'); ticks(130);
assert.equal(snap().held,false);
console.log('PASS E floor pickup, hand gap '+(floorGrabDistance*100).toFixed(1)+' cm');
walk(2.07,8.75);
expectAction('kitchen-tap');
const leverPivot=drawnScene.getObjectByName('Tap lever'), restLeverAngle=leverPivot.rotation.x;
tap('KeyE');
let interrupted=false;
for(let i=0;i<220;i++){
  ticks(1);
  const reach=window.apartmentQA.fixtureReach();
  if(reach?.id==='kitchen-tap' && reach.stroke>0 && reach.stroke<1){
    assert.ok(Math.abs(leverPivot.rotation.x-restLeverAngle)>.00001 && !snap().actions['kitchen-tap']);
    press('KeyA',true);ticks(1);press('KeyA',false);ticks(35);
    assert.ok(!snap().busy && !snap().actions['kitchen-tap'] && Math.abs(leverPivot.rotation.x-restLeverAngle)<1e-6);
    interrupted=true;break;
  }
}
assert.ok(interrupted,'Cancellation must restore the visible lever without starting the water');
walk(2.07,8.75);expectAction('kitchen-tap');tap('KeyE');
const lever = leverPivot.getObjectByName('Handle tip');
const tipLocal=new T.Vector3(0,lever.geometry.parameters.height/2,0);
const faucetSkin=drawnScene.getObjectByName('Ari Kale').getObjectByName('Skin');
let handleGap = Infinity;
for (let i = 0; i < 220; i++) {
  const wasOn = snap().actions['kitchen-tap']; ticks(1);
  if (!wasOn && snap().actions['kitchen-tap']) {
    const faucet=lever.localToWorld(tipLocal.clone());
    const indexPad=faucetSkin.getVertexPosition(7180,new T.Vector3()).applyMatrix4(faucetSkin.matrixWorld);
    handleGap=indexPad.distanceTo(faucet);
    if (process.env.CONTACT_TRACE) console.log('tap pose',indexPad.toArray(),faucet.toArray(),player());
  }
}
assert.ok(snap().actions['kitchen-tap'],'E starts kitchen tap');
assert.ok(handleGap < .006,'Index pad-to-lever tip gap '+handleGap.toFixed(3)+' m');
expectAction('kitchen-tap'); tap('KeyE'); ticks(150);
assert.equal(snap().actions['kitchen-tap'],false);
console.log('PASS E starts and stops tap, distal index-to-lever gap ' + (handleGap*100).toFixed(1) + ' cm');
assert.deepEqual([...prompted].sort(), [...Object.keys(snap().actions), 'tumbler'].sort());
console.log('PASS Every registered apartment action was selected through its normal proximity prompt');

// Feed a standard-mapping pad into the same per-frame Gamepad API path.
const pad = {
  connected: true, mapping: 'standard', axes: [0,0,0,0],
  buttons: Array.from({length:17}, () => ({ pressed:false }))
};
Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>[pad]});
const button = (i,down) => { pad.buttons[i].pressed=down; ticks(1); };
ticks(2);
expectAction('kitchen-tap');
button(0,true); ticks(145); button(0,false); ticks(4);
assert.equal(snap().actions['kitchen-tap'],true,'Holding A activates the control once');
button(0,true); button(0,false); ticks(145);
assert.equal(snap().actions['kitchen-tap'],false,'Second A press stops the tap');
button(3,true); button(3,false); assert.equal(drawnCamera.fov,67);
button(3,true); button(3,false); assert.equal(ui('toast'),'Third person');
button(11,true); assert.ok(Math.abs(drawnCamera.fov-24)<.001);
button(11,false); assert.equal(drawnCamera.fov,56);
button(9,true); button(9,false); assert.equal(snap().state,'paused');
const padPause = player();
pad.axes[0]=.75; ticks(20); assert.deepEqual(player(),padPause);
pad.axes[0]=0; button(9,true); button(9,false); assert.equal(snap().state,'playing');
const beforePadWalk = player();
pad.axes[0]=.10; ticks(15);
assert.ok(Math.hypot(player().x-beforePadWalk.x,player().z-beforePadWalk.z)<.005,'Left stick dead zone');
pad.axes[0]=.75; ticks(40); pad.axes[0]=0; ticks(25);
assert.ok(Math.hypot(player().x-beforePadWalk.x,player().z-beforePadWalk.z)>.30,'Left stick moves Ari');
console.log('PASS Synthetic standard gamepad left stick/dead zone, A interaction, Y camera and Menu pause/resume');

// Exercise the held object through the production inputs and scene, including
// the fitted character's lower lip and the world-space rim of the steel cup.
const face = drawnScene.getObjectByName('Skin');
const lowerLip = new T.Vector3(), axis = new T.Vector3(), toLip = new T.Vector3();
const cupHz = doorHz;
function rimToLip() {
  face.updateWorldMatrix(true, false);
  // In the browser the renderer updates the SkinnedMesh inverse bind matrix.
  face.updateMatrixWorld(true);
  face.getVertexPosition(face.userData.anatomy.lowerLip, lowerLip).applyMatrix4(face.matrixWorld);
  axis.set(0,1,0).applyQuaternion(cupVisual.quaternion);
  toLip.copy(lowerLip).sub(cupVisual.position).addScaledVector(axis, -.059);
  const planeDistance = toLip.dot(axis);
  const radialDistance = toLip.addScaledVector(axis, -planeDistance).length();
  return Math.hypot(planeDistance, radialDistance - .038);
}
function assertSip(start, interrupt = false) {
  const carry = cupVisual.position.clone();
  let contactFrames = 0, closest = Infinity, peakTilt = 0, peakHeight = 0, starts = 0;
  let raised = false;
  start();
  for (let i = 0; i < cupHz*2.4; i++) {
    ticks(1, cupHz);
    const s = snap();
    assert.ok(s.held, 'Drinking must retain the same steel tumbler');
    if (s.sip > .1 && !raised) { raised = true; starts++; }
    if (s.sip < .05) raised = false;
    const gap = rimToLip(), tilt = Math.acos(T.MathUtils.clamp(axis.y,-1,1));
    closest = Math.min(closest, gap);
    peakTilt = Math.max(peakTilt, tilt);
    peakHeight = Math.max(peakHeight, cupVisual.position.y - carry.y);
    assert.ok(Math.abs(grip().distanceTo(cupVisual.position)-.0572) < .006, 'Sip shifted the fitted tumbler within the hand');
    if (gap < .025 && tilt > .35) contactFrames++;
    if (interrupt && i === Math.floor(cupHz*.44)) {
      tap('KeyE');
      event(window,'keydown',{code:'KeyF',key:'f',repeat:true});
      tap('Escape'); assert.equal(snap().state,'paused');
      const pausedSip = snap().sip, pausedCup = cupVisual.position.clone();
      ticks(cupHz*.5,cupHz);
      assert.equal(snap().sip,pausedSip);
      assert.ok(cupVisual.position.distanceTo(pausedCup) < 1e-6, 'Pause advanced the drink pose');
      tap('Escape');
    }
  }
  assert.equal(starts,1,'One activation should raise the cup exactly once');
  assert.ok(contactFrames >= cupHz*.10,'Cup rim did not stay at the lower lip with a drinking tilt. Closest ' + closest);
  assert.ok(peakHeight > .20, 'Cup never rose out of its carry position');
  assert.equal(snap().sip,0, 'Sip must finish in the carry state');
  assert.ok(cupVisual.position.distanceTo(carry) < .055, 'Cup failed to return to normal carry');
  assert.ok(axis.y > .99,'Cup did not come upright after drinking');
  return {closestCm:+(closest*100).toFixed(2),peakDegrees:+T.MathUtils.radToDeg(peakTilt).toFixed(1),
    lipContactMs:Math.round(contactFrames*1000/cupHz),riseCm:+(peakHeight*100).toFixed(1)};
}
function checkSetDown(id, top, xRange, zRange, start) {
  assert.equal(snap().action, id);
  assert.match(ui('prompt-text'), /put.*tumbler/i);
  start();
  let release = null;
  for(let i=0;i<cupHz*4;i++){
    ticks(1,cupHz);
    if(!snap().held && !release) release = cupVisual.position.clone();
  }
  assert.ok(release, id + ' did not release');
  const onSurface = p => p.x > xRange[0]+.038 && p.x < xRange[1]-.038 &&
    p.z > zRange[0]+.038 && p.z < zRange[1]-.038 && Math.abs(p.y - top - .059) < .022;
  assert.ok(onSurface(release),id + ' released above or beyond its support: ' + release.toArray());
  assert.ok(onSurface(cupVisual.position), id + ' failed to settle on real furniture');
  assert.ok(release.distanceTo(cupVisual.position) < .03, id + ' slid or jumped after release');
  const atRest = cupVisual.position.clone();
  ticks(cupHz,cupHz);
  assert.ok(atRest.distanceTo(cupVisual.position) < .001,'Placed cup did not settle');
  assert.ok(axis.set(0,1,0).applyQuaternion(cupVisual.quaternion).y > .99,'Placed tumbler fell over');
  console.log('PASS ' +id+ ' released at '+release.y.toFixed(3)+' m, settled bottom at '+(cupVisual.position.y-.059).toFixed(3)+' m');
}

tap('Escape'); element('reset').dispatchEvent(new Event('click')); ticks(3);
event(canvas,'pointerdown',{pointerId:2,clientX:0,clientY:0,button:0});
event(canvas,'pointermove',{pointerId:2,clientX:90,clientY:0});
event(canvas,'pointerup',{pointerId:2});
tap('KeyF'); ticks(6);
assert.ok(!snap().held && snap().sip === 0, 'Empty-hand drink input must do nothing');
walk(3.15,5.65); walk(3.16,6.43); walk(1.66,6.44);
expectAction('tumbler'); tap('KeyE'); ticks(150);
walk(2.70,6.42);
const keyboardSip = assertSip(()=>tap('KeyF'),true);
const padSip = assertSip(()=>button(2,true)); button(2,false);
const touchSip = assertSip(()=>element('drink').dispatchEvent(new Event('click')));
console.log('PASS sip and recover through F, held Xbox X and the on-screen Drink button',
  JSON.stringify({keyboardSip,padSip,touchSip}));

const beforeMovingSip = player();
press('KeyD', true); tap('KeyF');
let movingLipGap = 0, movingSamples = 0;
for (let frame = 0; frame < cupHz; frame++) {
  ticks(1, cupHz);
  if (snap().sip >= .999 && player().speed > .25) {
    movingLipGap = Math.max(movingLipGap, rimToLip());
    movingSamples++;
  }
}
press('KeyD', false); ticks(cupHz, cupHz);
assert.ok(movingSamples >= .2*cupHz && movingLipGap < .025,
  'Cup lost lip contact in motion: ' + movingLipGap + ' m across ' + movingSamples + ' frames');
assert.ok(player().x > beforeMovingSip.x + .4 && snap().held && snap().sip === 0,
  'Ari must complete a sip and retain the tumbler while walking');
console.log('PASS walking sip, maximum rim-to-lip gap at full tilt '+(100*movingLipGap).toFixed(2)+' cm');

walk(2.70,6.42);
walk(2.70,4.43); walk(1.34,4.43);
checkSetDown('place-dining',.760,[.87,1.73],[4.73,6.21],()=>tap('KeyE'));
expectAction('tumbler'); tap('KeyE'); ticks(180); assert.ok(snap().held,'Repick placed dining cup');
walk(2.70,4.43); walk(2.70,6.42); walk(3.65,6.44); walk(3.65,7.52);
walk(3.05,8.42); walk(3.05,8.98);
checkSetDown('place-kitchen',.900,[.10,4.9],[9.285,9.935],()=>{button(0,true);button(0,false)});
expectAction('tumbler'); tap('KeyE'); ticks(180); assert.ok(snap().held,'Repick placed kitchen cup');
tap('KeyF'); ticks(18); assert.ok(snap().sip > 0);
tap('Escape'); element('reset').dispatchEvent(new Event('click')); ticks(140);
assert.ok(!snap().held && snap().sip===0,'Reset mid-sip must clear the occupied hand');
assert.ok(initialCup.distanceTo(cupVisual.position)<.03,'Reset must return the tumbler to the original table');

function fresh() {
  if(snap().state==='playing')tap('Escape');
  element('reset').dispatchEvent(new Event('click')); ticks(3);
  event(canvas,'pointerdown',{pointerId:9,clientX:0,clientY:0,button:0});
  event(canvas,'pointermove',{pointerId:9,clientX:90,clientY:0});
  event(canvas,'pointerup',{pointerId:9});
}
function seatedDrink(id) {
  expectAction(id); tap('KeyE'); watchSeatTransfer(()=>snap().seatAmount===1);
  assert.equal(snap().seat,id); assert.equal(snap().seatAmount,1);
  assert.ok(snap().held && !element('drink').hidden);
  const qa=window.apartmentQA, cup=drawnScene.getObjectByName('Steel water tumbler');
  // The interaction prompt becomes available before the back cushion settles.
  ticks(65);
  assertArmsClearOfShirt(id+' holding tumbler');
  const before=qa.joints().sides,axis=new T.Vector3(0,1,0);
  assert.ok(axis.applyQuaternion(cup.quaternion).y>.995 && before.every(arm=>
    arm.elbowFlex>50 && arm.elbowFlex<115 && arm.upperArmTilt<32), id+' braced the glass at arm’s length');
  const free=lapContact(drawnScene.getObjectByName('Ari Kale'),'Left');
  assert.ok(Number.isFinite(free.Hand) && Math.abs(free.Hand)<8, id+' free palm left the thigh');
  const anchor=player();
  press('KeyW',true); ticks(20); press('KeyW',false);
  assert.deepEqual(player(),anchor,'Seated movement displaced Ari');
  const result=assertSip(()=>tap('KeyF'),true);
  assert.ok(result.closestCm<1,'Seated rim contact on '+id);
  const returned=qa.joints().sides[0];
  assert.ok(Math.abs(returned.elbowFlex-before[0].elbowFlex)<7,
    id+' drink recovery changed elbow flexion from '+before[0].elbowFlex+' to '+returned.elbowFlex);
  tap('KeyE'); watchSeatTransfer(()=>!snap().seat);
  assert.ok(!snap().seat && snap().held,'Standing up emptied the occupied hand');
  console.log('PASS carry, sit, sip and stand with cup on '+id,JSON.stringify(result));
}
fresh();
walk(3.15,5.65); walk(3.16,6.43); walk(1.66,6.44);
expectAction('tumbler'); tap('KeyE'); ticks(150);
walk(2.75,6.44); walk(2.75,3.49); walk(1.45,3.53); walk(1.36,3.21);
seatedDrink('sofa');
walk(1.46,3.53); walk(3.50,3.52);
for(const [id,name,z] of [['bed-door','Bedroom door',3.35],['bath-door','Bathroom door',5.55]]) {
  for(const side of ['hall','room']){
    for(const open of [false,true]){
      walk(side==='hall'?4.39:5.80,z);
      cycleDoor(id,name,open,side,true);
    }
    if(side==='hall'){
      walk(5.80,z);
      if(id==='bed-door'){walk(5.90,1.92);seatedDrink('bed');walk(5.80,z)}
    }
  }
  walk(4.42,z);
}
console.log('PASS opposite-hand knob contact from both sides of both doors while the right hand keeps the cup');

fresh();
function displacementDuring(frames,hz){
  const start=player(); press('KeyD',true); ticks(frames,hz); press('KeyD',false);
  const end=player(); return Math.hypot(end.x-start.x,end.z-start.z);
}
const hitch=displacementDuring(1,5); fresh();
const normal=displacementDuring(12,60);
assert.ok(normal>.10 && Math.abs(hitch-normal)<.002,'200 ms foreground stall lost movement: '+hitch+' vs '+normal);
console.log('PASS 200 ms foreground stall matched twelve frames, '+hitch.toFixed(3)+' m');

fresh();
press('KeyW',true);ticks(8);
document.hidden=true;event(document,'visibilitychange',{}); assert.equal(snap().state,'paused');
const hiddenPos=player();ticks(1,1/45);
assert.deepEqual(player(),hiddenPos,'Hidden tab advanced simulation');
press('KeyW',false);document.hidden=false;event(document,'visibilitychange',{});
assert.equal(snap().state,'paused');tap('Escape');ticks(70);
const stopped=player();ticks(60);assert.deepEqual(player(),stopped,'Stale key after tab return');
console.log('PASS hidden-tab key release, 45-second gap and explicit resume');

fresh();
const standingHip = gripBone('Hips').getWorldPosition(new T.Vector3()).y;
walk(2.65,3.49); walk(1.45,3.53); walk(1.36,3.21);
expectAction('sofa');tap('KeyE');ticks(150);
assert.ok(gripBone('Hips').getWorldPosition(new T.Vector3()).y < standingHip-.14);
fresh();
assert.ok(!snap().seat && Math.abs(gripBone('Hips').getWorldPosition(new T.Vector3()).y-standingHip)<.025);
walk(4.39,3.35);expectAction('bed-door');tap('KeyE');
for(let i=0;i<200 && snap().actions['bed-door'];i++)ticks(1);
for(let i=0;i<100 && Math.abs(openLeaf.rotation.y)<.25;i++)ticks(1);
assert.ok(Math.abs(openLeaf.rotation.y)>=.25 && Math.abs(openLeaf.rotation.y)<1.45,'Door reached a partial angle during restart test');
fresh();assert.ok(snap().actions['bed-door'] && !snap().busy);
assert.ok(Math.abs(openLeaf.rotation.y)<.05);
console.log('PASS restart from a fully seated pose and a partially closed door');

function padForward(brisk) {
  fresh();
  const start=player();
  pad.axes[1]=-1;pad.buttons[4].pressed=brisk;ticks(48);
  pad.axes[1]=0;pad.buttons[4].pressed=false;
  return Math.hypot(player().x-start.x,player().z-start.z);
}
const normalStick=padForward(false), briskStick=padForward(true);
assert.ok(briskStick>normalStick+.26,'Left bumper travel '+briskStick+' vs walk '+normalStick);
fresh();const beforeLook=drawnCamera.getWorldDirection(new T.Vector3());
pad.axes[2]=.65;pad.axes[3]=.35;ticks(25);pad.axes[2]=pad.axes[3]=0;
assert.ok(drawnCamera.getWorldDirection(new T.Vector3()).angleTo(beforeLook)>.15,'Right stick must turn the view');
tap('KeyC');ticks(1);
assert.ok(Math.hypot(drawnCamera.position.x-player().x,drawnCamera.position.z-player().z)<.001);
assert.ok(Math.abs(drawnCamera.position.y-window.apartmentQA.pose().eyes[1])<.001,
  'First-person height must follow the fitted eyes');
console.log('PASS gamepad brisk walking, two-axis camera and first-person eye position');
fresh();
const stick=element('stick');
event(stick,'pointerdown',{pointerId:10,clientX:91,clientY:50});
event(stick,'pointermove',{pointerId:99,clientX:10,clientY:50});
const touchStart=player();ticks(20);
event(stick,'pointercancel',{pointerId:10}); ticks(70);
assert.ok(player().x>touchStart.x+.21,'Touch movement was lost to a second pointer');
const touchStop=player();ticks(40);assert.deepEqual(player(),touchStop);
event(stick,'pointerdown',{pointerId:11,clientX:50,clientY:10});
event(window,'blur',{});assert.equal(snap().state,'paused');
tap('Escape');ticks(60);assert.deepEqual(player(),touchStop,'Blur retained the touch stick');
pad.axes[0]=1;ticks(10);pad.connected=false;ticks(60);
const disconnect=player();ticks(25);assert.deepEqual(player(),disconnect,'Disconnected gamepad kept moving Ari');
pad.axes[0]=0;pad.connected=true;ticks(2);
console.log('PASS cancelled or competing touch pointers, blur and gamepad disconnection');

tap('Escape');
const galleryButton=infoButtons.find(b=>b.dataset.open==='gallery'), dialog=element('info-dialog');
galleryButton.dispatchEvent(new Event('click'));assert.ok(dialog.open);
const thumbnails=element('gallery-grid').children;
assert.equal(thumbnails.length,17);
for(let i=0;i<17;i++){
  thumbnails[i].dispatchEvent(new Event('click'));
  assert.equal(element('detail-image').src,i===16?'./assets/ari-reference.jpg':'./assets/reference/'+String(i+1).padStart(2,'0')+'.jpg');
}
event(window,'keydown',{code:'ArrowRight',key:'ArrowRight'});assert.match(ui('detail-caption'),/Living room · 1/);
event(window,'keydown',{code:'ArrowLeft',key:'ArrowLeft'});assert.equal(ui('detail-caption'),'Ari Kale');
tap('Escape');assert.ok(dialog.open&&element('gallery-detail').hidden);
tap('Escape');assert.ok(!dialog.open && snap().state==='paused');
assert.equal(document.activeElement,galleryButton);
infoButtons.find(b=>b.dataset.open==='controls').dispatchEvent(new Event('click'));
assert.ok(dialog.open&&!element('controls').hidden);element('close-info').dispatchEvent(new Event('click'));
console.log('PASS all sixteen apartment reference photos, character sheet, wrapping, controls and focus return');

tap('Escape');
canvas.dispatchEvent(new Event('webglcontextlost',{cancelable:true}));
assert.equal(snap().state,'lost');const afterLoss=player();
tap('Escape');press('KeyW',true);ticks(20);press('KeyW',false);
assert.deepEqual(player(),afterLoss);assert.ok(element('start').disabled && /Reload/i.test(ui('load-error')));
console.log('PASS running context loss freezes simulation and shows recovery');
