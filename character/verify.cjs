// Node 22.15+. Exercise the shipped rig and the same animation code the game runs.
// Texture decoding and drawing need a browser. All geometry and skinning are real.
const { registerHooks } = require('node:module');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const { readFileSync } = require('node:fs');
const assert = require('node:assert/strict');

const base = pathToFileURL(path.resolve(__dirname, '..') + path.sep);
const imports = new Map([
  ['three', 'vendor/three.module.js'],
  ['three/addons/loaders/GLTFLoader.js', 'vendor/addons/GLTFLoader.js']
]);
registerHooks({
  resolve(specifier, context, next) {
    return imports.has(specifier) ? { url: new URL(imports.get(specifier), base).href, shortCircuit: true } : next(specifier, context);
  }
});

async function verify() {
  const THREE = await import('three');
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  globalThis.self = globalThis;
  globalThis.createImageBitmap = async () => ({ width: 1, height: 1 });
  GLTFLoader.prototype.loadAsync = function (url) {
    const file = readFileSync(new URL(url));
    return this.parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), '');
  };
  THREE.TextureLoader.prototype.loadAsync = async () => new THREE.Texture();
  const { createAri } = await import(new URL('character/ari.js', base).href);
  const point = new THREE.Vector3();

  for (const speed of [.6, 1.4, 2.2]) {
    const ari = await createAri(), skin = ari.root.getObjectByName('Skin');
    assert.equal(skin.skeleton.bones.length, 52);
    const feet = [];
    const position = skin.geometry.attributes.position;
    for (let j=0; j<position.count; j++) if (position.getY(j)<.08) feet.push(j);
    for (let frame=0; frame<140; frame++) {
      ari.root.position.z += speed/60;
      ari.update(1/60, {speed});
      if (frame<35) continue;
      ari.root.updateMatrixWorld(true);
      let lowest = Infinity;
      for (const i of feet) {
        skin.getVertexPosition(i,point).applyMatrix4(skin.matrixWorld);
        lowest = Math.min(lowest,point.y);
      }
      assert.ok(lowest >= -.001 && lowest < .004, 'Foot lost the floor at ' + speed + ' m/s');
    }
  }

  const ari = await createAri();
  ari.root.position.set(3,0,-3);
  ari.root.rotation.y = Math.PI/2;
  const target = new THREE.Vector3(3.48,.10,-2.80);
  for (let frame=0; frame<120; frame++) ari.update(1/60,{reach:1,reachTarget:target});
  assert.ok(ari.getHandPosition(point).distanceTo(target) < .02, 'Palm missed the floor-level object');
  for (let frame=0; frame<120; frame++) ari.update(1/60,{seated:true,seatHeight:.48});
  ari.root.updateMatrixWorld(true);
  const pants = ari.root.getObjectByName('Cotton_Trousers');
  let seat = Infinity;
  for (let i=0; i<pants.geometry.attributes.position.count; i++) {
    pants.getVertexPosition(i,point).applyMatrix4(pants.matrixWorld);
    ari.root.worldToLocal(point);
    if (Math.abs(point.x)<.13 && point.z>-.21 && point.z<.02) seat = Math.min(seat,point.y);
  }
  assert.ok(seat>.445 && seat<.49, 'Seated body missed the cushion, contact y=' +seat);
  console.log('Passed purchased rig, sole contact at three speeds, rotated floor pickup, and seated contact.');
}
verify().catch(err => { console.error(err); process.exitCode = 1; });
