import assert from 'node:assert/strict';
import {T} from './local-game.mjs';

const {createAri} = await import('../character/ari.js');
const {root, getEyePosition} = await createAri();
const skin = root.getObjectByName('Skin');
const eyes = root.getObjectByName('AriEyes');
const rims = root.getObjectByName('AriLidRims');
assert.ok(eyes?.isSkinnedMesh && rims?.isSkinnedMesh, 'Missing fitted eye surfaces');
assert.ok(eyes.material.map && eyes.material.roughness < skin.material.roughness);
assert.ok(rims.material.roughnessMap, 'The lower tearline needs its wet finish');

const aim = getEyePosition(new T.Vector3());
const blinkIndex = skin.morphTargetDictionary.Blink;
skin.morphTargetInfluences[blinkIndex] = 1;
assert.ok(getEyePosition(new T.Vector3()).distanceTo(aim) < .00001, 'A blink moved the eye camera');
skin.morphTargetInfluences[blinkIndex] = 0;

function areaAtBlink(mesh, weight) {
  const {attributes, index, morphAttributes} = mesh.geometry;
  const blink = morphAttributes.position[mesh.morphTargetDictionary.Blink];
  const delta = new T.Vector3();
  const points = Array.from({length: attributes.position.count}, (_, i) =>
    new T.Vector3().fromBufferAttribute(attributes.position, i)
      .addScaledVector(delta.fromBufferAttribute(blink, i), weight));
  const ab = new T.Vector3(), ac = new T.Vector3();
  const area = [0, 0];
  for (let i = 0; i < index.count; i += 3) {
    const a = points[index.getX(i)], b = points[index.getX(i + 1)], c = points[index.getX(i + 2)];
    area[a.x < 0 ? 0 : 1] += ab.subVectors(b, a).cross(ac.subVectors(c, a)).length() / 2;
  }
  return area;
}

for (const mesh of [eyes, rims]) {
  assert.deepEqual(mesh.morphTargetDictionary, skin.morphTargetDictionary);
  const open = areaAtBlink(mesh, 0), half = areaAtBlink(mesh, .5), closed = areaAtBlink(mesh, 1);
  for (let side = 0; side < 2; side++) {
    assert.ok(open[side] > .00001, mesh.name + ' lacks an open surface');
    assert.ok(half[side] > .25 * open[side] && half[side] < .75 * open[side], mesh.name + ' lost its half blink');
    // A remaining triangle can expose the iris in profile even if its frontal
    // projection is zero. Measure full 3D surface area on each side.
    assert.ok(closed[side] < open[side] * .0005, mesh.name + ' shows through at full closure');
  }
}

const {attributes, morphAttributes} = eyes.geometry;
const positions = attributes.position;
for (const sign of [-1, 1]) {
  const vertices = Array.from({length: positions.count}, (_, i) => i)
    .filter(i => sign * positions.getX(i) > 0);
  const xs = vertices.map(i => positions.getX(i));
  const min = Math.min(...xs), max = Math.max(...xs);
  const relativeX = i => (positions.getX(i) - min) / (max - min);
  const center = vertices.filter(i =>
    Math.abs(relativeX(i) - .5) < .08 && Math.abs(attributes.uv.getY(i) - .55) < .10);
  const corners = vertices.filter(i => relativeX(i) < .001 || relativeX(i) > .999);
  assert.ok(center.length && corners.length);
  for (const name of ['LookLeft', 'LookRight', 'LookDown']) {
    const delta = morphAttributes.position[eyes.morphTargetDictionary[name]];
    const shift = i => name === 'LookDown' ? -delta.getY(i) : delta.getX(i) * (name === 'LookLeft' ? 1 : -1);
    assert.ok(center.every(i => shift(i) > (name === 'LookDown' ? .0007 : .002)), name + ' lost its iris displacement');
    assert.ok(corners.every(i => Math.hypot(delta.getX(i), delta.getY(i), delta.getZ(i)) < .00001),
      name + ' pulled an eye corner out of its socket');
  }
}
console.log('Both eyes steer within their lid margins and fully close in the exported rig.');
