import assert from 'node:assert/strict';
import {T} from './local-game.mjs';

const {createAri} = await import('../character/ari.js');

const {root, update, state, getEyePosition} = await createAri();
const skin = root.getObjectByName('Skin');
assert.ok(skin.material.map && skin.material.roughnessMap && skin.material.userData.closedLids);
for (const name of ['AriEyes', 'AriLidRims']) {
  assert.ok(!root.getObjectByName(name)?.visible, 'Extra eye surface covers the photographed eye');
}

const aim = getEyePosition(new T.Vector3());
const shapes = skin.morphTargetDictionary, weights = skin.morphTargetInfluences;
weights[shapes.Blink] = 1;
assert.ok(getEyePosition(new T.Vector3()).distanceTo(aim) < .00001, 'Blink shifted the eye camera');
weights[shapes.Blink] = 0;

// Follow the strongest iris displacement on each half of the actual skin.
const pos = skin.geometry.attributes.position;
const deltas = skin.geometry.morphAttributes.position;
for (const side of [-1, 1]) {
  let pupil = -1;
  const left = deltas[shapes.LookLeft], right = deltas[shapes.LookRight], down = deltas[shapes.LookDown];
  for (let i = 0; i < pos.count; i++) {
    if (side*pos.getX(i)>0 && (pupil<0 || left.getX(i)>left.getX(pupil))) pupil=i;
  }
  assert.ok(left.getX(pupil)>.0015 && right.getX(pupil)<-.0015 && down.getY(pupil)<-.0008,
    'The photographed iris lost its three gaze directions');
}

state.blinkTime = 0;
let peak = 0;
for (let i=0; i<24; i++) {
  update(1/60, {});
  peak = Math.max(peak, weights[shapes.Blink]);
}
assert.ok(peak>.98 && weights[shapes.Blink]<.01, 'Ari must close and reopen both lids');
console.log('Published portrait surface, gaze, blink and eye camera passed.');
