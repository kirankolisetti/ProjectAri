import assert from 'node:assert/strict';
import {T} from './local-game.mjs';

const {createAri} = await import('../character/ari.js');
const ari = await createAri();
const skin = ari.root.getObjectByName('Skin');
const {geometry} = skin;
const {position, uv} = geometry.attributes;
const scale = skin.userData.anatomy.scale;
const bind = new T.Mesh(geometry, new T.MeshBasicMaterial({side:T.DoubleSide}));
const ray = new T.Raycaster();

// Independently registered (height, forward) points from the two side portraits,
// expressed in vendor metres before the common stature scale.
const ears = [
  {name:'Left', sign:1, tileX:1352, bowl:[1.71462,.03925], tragus:[1.72207,.04683],
    forkHeight:1.737793, forkZ:[.038085,.034003,.028755], ridge:[1.71462,.03050], lobe:[1.69993,.04333], cheek:[1.69711,.05033]},
  {name:'Right', sign:-1, tileX:1868, bowl:[1.71115,.03371], tragus:[1.71744,.03892],
    forkHeight:1.733967, forkZ:[.020167,.025896,.030583], ridge:[1.71115,.02225], lobe:[1.69549,.03735], cheek:[1.69226,.04933]}
];

function lateralMillimetres(sign, [y,z]) {
  const hits = [];
  for (const dy of [-.0004,0,.0004]) for (const dz of [-.0004,0,.0004]) {
    ray.set(new T.Vector3(sign*.25, scale*y+dy, scale*z+dz), new T.Vector3(-sign,0,0));
    const [first] = ray.intersectObject(bind);
    assert.ok(first, 'Missing ear skin at the reference landmark');
    hits.push(sign*first.point.x*1000);
  }
  return hits.sort((a,b) => a-b)[4];
}

const measurements = ears.map(ear => {
  const at = landmark => lateralMillimetres(ear.sign, ear[landmark]);
  // Two ridges must flank the triangular fossa at the same portrait height.
  const [first,floor,second]=ear.forkZ.map(z=>lateralMillimetres(ear.sign,[ear.forkHeight,z]));
  return {name:ear.name, fork:Math.min(first,second)-floor, bowl:(at('tragus')+at('ridge'))/2-at('bowl'), lobe:at('lobe')-at('cheek')};
});
for (const {name,bowl,lobe,fork} of measurements) {
  console.log(name+' ear, bowl below adjacent folds '+bowl.toFixed(2)+' mm, lobule above cheek '+lobe.toFixed(2)+' mm, smaller branch above its groove '+fork.toFixed(2)+' mm.');
}
for (const {name,bowl,lobe,fork} of measurements) {
  assert.ok(fork>1 && fork<8, name+' upper ear must have two distinct modeled ridges');
  assert.ok(bowl>3 && bowl<12, name+' ear lost the modeled hollow between the tragus and antihelix');
  assert.ok(lobe>3 && lobe<12, name+' lobule lost its rounded projection from the cheek');
}

// Check triangle extents so a UV seam cannot run across a foot island.
// The skin on both sides of each cut must still meet as the neck moves.
const duplicates = [];
for (const {name,sign,tileX} of ears) {
  const region = new Set(), neighbours = new Map();
  for (let f=0; f<geometry.index.count; f+=3) {
    const ids = [0,1,2].map(i => geometry.index.getX(f+i));
    const xs = ids.map(i => uv.getX(i)*2048), ys = ids.map(i => uv.getY(i)*2048);
    if (Math.max(...xs)<tileX || Math.min(...xs)>tileX+160 || Math.max(...ys)<1400 || Math.min(...ys)>1652) continue;
    assert.ok(ids.every((id,i) => xs[i]>=tileX && xs[i]<=tileX+160 && ys[i]>=1400 && ys[i]<=1652
      && position.getY(id)>1.66*scale && position.getX(id)*sign>.05*scale), name+' ear chart overlaps other skin');
    ids.forEach(id => region.add(id));
  }
  assert.ok(region.size>100, 'Missing '+name+' ear chart');
  for (let i=0; i<position.count; i++) {
    if (position.getY(i)<1.66*scale || position.getX(i)*sign<.05*scale) continue;
    const key = [position.getX(i),position.getY(i),position.getZ(i)].join('/');
    if (!neighbours.has(key)) neighbours.set(key, []);
    neighbours.get(key).push(i);
  }
  const pairs = [];
  for (const list of neighbours.values()) {
    const inside = list.find(id => region.has(id)), outside = list.find(id => !region.has(id));
    if (inside!==undefined && outside!==undefined) pairs.push([inside,outside]);
  }
  assert.ok(pairs.length>=8, name+' ear lacks a continuous attachment');
  duplicates.push(...pairs);
}
const a = new T.Vector3(), b = new T.Vector3();
for (const pose of [{lookYaw:.38},{seated:1,seatHeight:.48,lookYaw:-.38}]) {
  for (let i=0; i<60; i++) ari.update(1/60,pose);
  ari.root.updateMatrixWorld(true);
  for (const [i,j] of duplicates) {
    assert.ok(skin.getVertexPosition(i,a).distanceTo(skin.getVertexPosition(j,b))<.00001,
      'Ear texture seam separated during a head turn');
  }
}
console.log('Both ear attachments stay closed through standing and seated head turns.');
