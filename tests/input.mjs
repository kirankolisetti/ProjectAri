// Run with Node 22.15+ using node tests/input.mjs. Set DOOR_TEST_HZ to
// 30, 60 (default) or 120 to repeat the door and cup measurements. The game, DOM event
// handlers, character rig, animation, geometry and simulation are production
// modules. Drawing, image decode, device events and the frame clock run locally.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';

const root = new URL('../', import.meta.url);
const threeURL = new URL('vendor/three.module.js', root);
const loaderURL = new URL('vendor/addons/GLTFLoader.js', root);
let drawnScene, drawnCamera;
globalThis.TestRenderer = class {
  shadowMap = {};
  capabilities = { isWebGL2: false };
  info = { render: { calls: 0 } };
  renderTarget = null;
  getRenderTarget() { return this.renderTarget; }
  setRenderTarget(target) { this.renderTarget = target; }
  setPixelRatio() {}
  setSize() {}
  render(scene, camera) { drawnScene = scene; drawnCamera = camera; }
};
const moduleText = 'export * from ' + JSON.stringify(threeURL.href) + ';export const WebGLRenderer = globalThis.TestRenderer;';
const shim = 'data:text/javascript;base64,' + Buffer.from(moduleText).toString('base64');
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'three') return { url: shim, shortCircuit: true };
    if (specifier === 'three/addons/loaders/GLTFLoader.js') return { url: loaderURL.href, shortCircuit: true };
    return next(specifier, context);
  }
});
const paint = new Proxy({ createLinearGradient: () => ({ addColorStop() {} }) }, {
  get: (obj, prop) => obj[prop] ?? (() => {})
});
class Element extends EventTarget {
  dataset = {}; style = {}; children = []; open = false; hidden = false;
  clientWidth = 1280; clientHeight = 720; textContent = '';
  getContext() { return paint; }
  append(...children) { this.children.push(...children); }
  focus() {} setAttribute() {} setPointerCapture() {} releasePointerCapture() {}
  hasPointerCapture() { return false; }
  querySelector() { return this.children[0] ||= new Element(); }
}
const html = await readFile(new URL('index.html', root), 'utf8');
const elements = new Map([...html.matchAll(/\bid="([^"]+)"/g)].map(match => [match[1], new Element()]));
const element = id => { assert.ok(elements.has(id), 'DOM element missing: ' + id); return elements.get(id); };
globalThis.document = Object.assign(new EventTarget(), {
  body: new Element(), createElement: () => new Element(), getElementById: element,
  querySelector: selector => selector === 'dialog[open]' ? null : element(selector.slice(1)),
  querySelectorAll: () => []
});
globalThis.window = Object.assign(new EventTarget(), { setTimeout: () => 0, clearTimeout() {} });
globalThis.self = globalThis;
globalThis.location = { search: '?qa' };
globalThis.createImageBitmap = async () => ({ width: 256, height: 256 });
let now = 100, nextFrame;
Object.defineProperty(globalThis, 'performance', { configurable: true, value: { now: () => now } });
globalThis.requestAnimationFrame = callback => { nextFrame = callback; };
const T = await import('three');
const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
GLTFLoader.prototype.loadAsync = async function (url) {
  const bytes = await readFile(new URL(url));
  return this.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
};
T.TextureLoader.prototype.load = function (url, onLoad) {
  const texture = new T.Texture();
  onLoad?.(texture);
  return texture;
};
await import(new URL('game.mjs', root));
for (let i = 0; !window.apartmentQA && i < 500; i++) {
  assert.ok(!element('load-error').textContent, element('load-error').textContent);
  await new Promise(resolve => setTimeout(resolve, 10));
}
assert.ok(window.apartmentQA, 'Game did not boot');
const snap = () => window.apartmentQA.snapshot();
const player = () => snap().player;
const ui = name => element(name).textContent;
const event = (target, name, fields) => target.dispatchEvent(Object.assign(new Event(name, { cancelable: true }), fields));
const keys = new Set();
function press(key, held) {
  if (keys.has(key) === held) return;
  event(window, held ? 'keydown' : 'keyup', { key: key === 'Escape' ? key : key.replace('Key',''), code: key, repeat: false });
  held ? keys.add(key) : keys.delete(key);
}
function tap(key) { press(key, true); press(key, false); }
function ticks(frames, hz = 60) {
  for (let i = 0; i < frames; i++) { now += 1000 / hz; nextFrame(now); }
}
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
function grip() {
  gripBone('RightHand').getWorldPosition(palm);
  gripBone('RightHandMiddle1').getWorldPosition(finger);
  return palm.lerp(finger,.72);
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
function cycleDoor(id, name, open, side) {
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
      initialGap = grip().distanceTo(startKnob);
    }
    if (contactFrame === undefined) continue;
    const elapsed = frame - contactFrame;
    if (elapsed <= doorHz * 7 / 30) {
      knob.getWorldPosition(knobPosition);
      const gap = grip().distanceTo(knobPosition);
      maxGap = Math.max(maxGap, gap);
      if (elapsed === doorHz / 10) gap100ms = gap;
      if (elapsed === doorHz * 7 / 30) travel = startKnob.distanceTo(knobPosition);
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
  const label = name + ', ' + side + ' ' + (open ? 'open' : 'close');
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
tap('KeyC'); ticks(1); assert.equal(drawnCamera.fov, 67);
tap('KeyC'); ticks(1); assert.equal(drawnCamera.fov, 56);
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
expectAction('sofa'); tap('KeyE'); ticks(135);
assert.equal(snap().seat, 'sofa'); assert.equal(snap().seatAmount, 1);
assert.equal(ui('prompt-text'), 'Stand up');
tap('KeyE'); ticks(95); assert.equal(snap().seat, undefined);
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
walk(5.90,1.92); expectAction('bed'); tap('KeyE'); ticks(135);
assert.equal(snap().seat,'bed'); assert.equal(snap().seatAmount,1);
tap('KeyE'); ticks(95); assert.equal(snap().seat,undefined);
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
expectAction('kitchen-tap'); tap('KeyE');
const lever = drawnScene.getObjectByName('Tap lever').getObjectByName('Handle tip');
const faucet = lever.localToWorld(new T.Vector3(0,lever.geometry.parameters.height/2,0));
let handleGap = Infinity;
for (let i = 0; i < 220; i++) {
  const wasOn = snap().actions['kitchen-tap']; ticks(1);
  if (!wasOn && snap().actions['kitchen-tap']) {
    handleGap = grip().distanceTo(faucet);
    if (process.env.CONTACT_TRACE) console.log('tap pose',palm.toArray(),faucet.toArray(),player());
  }
}
assert.ok(snap().actions['kitchen-tap'],'E starts kitchen tap');
assert.ok(handleGap < .065,'Grip-to-tap gap '+handleGap.toFixed(3)+' m');
expectAction('kitchen-tap'); tap('KeyE'); ticks(150);
assert.equal(snap().actions['kitchen-tap'],false);
console.log('PASS E starts and stops tap, grip gap ' + (handleGap*100).toFixed(1) + ' cm');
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
const face = drawnScene.getObjectByName('AriFeatures');
const lowerLip = new T.Vector3(), axis = new T.Vector3(), toLip = new T.Vector3();
const cupHz = doorHz;
function rimToLip() {
  face.updateWorldMatrix(true, false);
  // In the browser the renderer updates the SkinnedMesh inverse bind matrix.
  face.updateMatrixWorld(true);
  face.getVertexPosition(1442, lowerLip).applyMatrix4(face.matrixWorld);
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
    assert.ok(grip().distanceTo(cupVisual.position) < .045, 'Hand clipped away from the held cup');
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
