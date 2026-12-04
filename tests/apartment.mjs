// Run with node tests/apartment.mjs. The production meshes and colliders are
// built together. Only texture decoding and 2D artwork painting are stubbed.
import assert from 'node:assert/strict';
import * as WebGLThree from '../vendor/three.module.js';
import { ApartmentSimulation } from '../simulation.mjs';
import { buildApartment, roomAt, rooms, spawn, tumblerSpawn } from '../world/apartment.mjs';
import { createKit } from '../world/kit.mjs';
import { buildLiving } from '../world/living.mjs';
import { buildWetrooms } from '../world/wetrooms.mjs';

class HeadlessTextureLoader {
  load() { return new WebGLThree.Texture(); }
}
const T = { ...WebGLThree, TextureLoader: HeadlessTextureLoader };
const paint = new Proxy({ createLinearGradient: () => ({ addColorStop() {} }) }, {
  get: (target, key) => target[key] ?? (() => {})
});
globalThis.document = {
  createElement(type) {
    assert.equal(type, 'canvas');
    return { getContext: () => paint };
  }
};
const scene = new T.Scene();
const simulation = new ApartmentSimulation(spawn);
const actions = new Map(), updates = [];
const ctx = {
  THREE: T, kit: createKit(T), scene, simulation, updates,
  solid: (id, x, y, z, w, h, d) => simulation.addBox({ id, x, y, z, w, h, d }),
  action: a => { assert.ok(!actions.has(a.id)); actions.set(a.id, a); }
};
buildApartment(ctx);
buildLiving(ctx);
buildWetrooms(ctx);
// Looking back from a floor pickup, the projecting dish rack is closer to
// the player camera than the kitchen wall behind it.
const rackRay=simulation.castSegment({x:3.38,y:1.8,z:9.15},{x:3.38,y:1.8,z:10.05},.095);
assert.ok(rackRay>.35 && rackRay<.55,'Shoulder camera crossed the kitchen dish rack');
simulation.spawnTumbler(tumblerSpawn);
const visited = new Set(), reached = new Set();
const p = simulation.player;
let elapsed = 0;
let facing = { x: 0, z: 1 };

function frame(input) {
  elapsed += 1 / 60;
  for (const update of updates) update(1 / 60, elapsed);
  if (simulation.tumbler.held && !input.hand) {
    const length = Math.hypot(input.x || 0, input.z || 0);
    if (length > .05) facing = { x: input.x / length, z: input.z / length };
    input = { ...input, hand: {
      x: p.x + .32 * facing.x + .16 * facing.z,
      y: p.y + 1.04,
      z: p.z + .32 * facing.z - .16 * facing.x
    } };
  }
  simulation.advance(1 / 60, input);
  visited.add(roomAt(p.x, p.z).id);
}

function walk(x, z) {
  for (let i = 0; i < 520; i++) {
    const dx = x - p.x, dz = z - p.z, dist = Math.hypot(dx, dz);
    if (dist < 0.025 && p.speed < 0.12) return;
    const strength = Math.min(1, dist * 2.75);
    frame({ x: dx / Math.max(dist, 0.0001) * strength, z: dz / Math.max(dist, 0.0001) * strength });
  }
  throw new Error('Route to ' + [x, z] + ' blocked at ' + [p.x, p.z].map(n => n.toFixed(2)));
}

function observe(id) {
  const a = actions.get(id);
  assert.ok(a, 'Action missing: ' + id);
  assert.ok(Math.hypot(a.x - p.x, a.z - p.z) < a.radius, 'Beyond reach: ' + id);
  if (a.approach) {
    walk(a.approach.x, a.approach.z);
    assert.ok(Math.hypot(a.approach.x - p.x, a.approach.z - p.z) < 0.05, 'Exact approach: ' + id);
    assert.equal(simulation.querySolid({ x: a.approach.x, y: a.approach.y || 0, z: a.approach.z }), null);
  }
  const target = a.control?.point() || a.reachTarget || a.target;
  if (target) {
    const architecturalIds = simulation.boxes.filter(box => /^(wall-|entry-closed|bed-door|bath-door)/.test(box.id)).map(box => box.id);
    const ignoreIds = new Set(simulation.boxes.filter(box => !architecturalIds.includes(box.id)).map(box => box.id));
    const shoulder = { x: p.x, y: p.y + 1.35, z: p.z };
    assert.ok(simulation.castSegment(shoulder, target, 0, { ignoreIds }) >= 0.99, 'Wall or door blocks the reaching arm: ' + id);
  }
  reached.add(id);
  return a;
}

function toggle(id) {
  const a = observe(id);
  a.onChange(!a.initial);
  frame({});
  a.onChange(Boolean(a.initial));
  frame({});
}

function doorway(id, z) {
  walk(4.46, z);
  const a = observe(id);
  const before = { x: 4.55, y: 1.2, z }, after = { x: 5.6, y: 1.2, z };
  a.onChange(false);
  for (let i = 0; i < 75; i++) frame({});
  assert.ok(simulation.castSegment(before, after, .025) < .5, id + ' closes across the passage');
  // Push continuously against the actual closed leaf.
  for (let i = 0; i < 45; i++) frame({ x: 1 });
  assert.ok(p.x < 4.78 && p.x > 4.65, id + ' stops the player');
  walk(4.45, z);
  a.onChange(true);
  for (let i = 0; i < 75; i++) frame({});
  assert.equal(simulation.castSegment(before, after, .025), 1, id + ' clears the passage');
  walk(5.65, z);
}

// Windows and ceilings close the envelope for camera casts and released props.
for (const [inside, outside] of [
  [[0.4, 1.6, 2.45], [-0.4, 1.6, 2.45]], [[8.8, 1.6, 2.6], [9.6, 1.6, 2.6]],
  [[2, 1.60, 9.6], [2, 1.60, 10.4]], [[8.8, 2.2, 5.55], [9.6, 2.2, 5.55]]
]) {
  const point = ([x, y, z]) => ({ x, y, z });
  for (const filter of ['blocksCamera', 'blocksProps']) {
    const obstruction = simulation.castSegment(point(inside), point(outside), 0, { filter });
    assert.ok(obstruction > 0.3 && obstruction < 0.7, filter + ' window closure at ' + inside);
  }
}
for (const room of rooms) {
  const x = (room.x0 + room.x1) / 2, z = (room.z0 + room.z1) / 2;
  const hit = simulation.castSegment({ x, y: 2.85, z }, { x, y: 3.15, z }, 0.04);
  assert.ok(hit > 0 && hit < 1, room.name + ' ceiling closes the camera envelope');
}
assert.equal(simulation.querySolid(p), null, 'Production spawn is clear');
walk(2.65, 3.48);
walk(1.36, 3.48);
walk(1.36, 2.69); observe('sofa');
walk(1.36, 1.04);
walk(2.42, 0.60); toggle('living-fan');
walk(3.94, 1.63); toggle('television');
walk(3.75, 3.35);
doorway('bed-door', 3.35);
walk(5.77, 2.51); toggle('bed-fan');
walk(5.89, 1.88); observe('bed');
walk(5.90, 1.12); toggle('bedside-lamp');
walk(5.78, 3.35);
walk(4.42, 3.35);
walk(4.42, 5.55);
doorway('bath-door', 5.55);
walk(6.23, 5.53); toggle('basin-tap');
walk(8.43, 5.68); toggle('shower');
assert.ok(p.grounded && p.y > 0.06 && p.y < 0.13, 'Ari stands on the raised wet-room floor');
walk(6.23, 5.55); walk(4.4, 5.55);
walk(3.25, 6.43); walk(1.45, 6.47);
assert.ok(simulation.tumbler.settled, 'Original tumbler rests on dining table');
assert.ok(Math.abs(simulation.tumbler.y - 0.819) < 0.008);
assert.ok(Math.hypot(p.x - simulation.tumbler.x, p.z - simulation.tumbler.z) < 0.50, 'Tumbler within bent-arm reach');
assert.ok(simulation.pickup({ x: p.x, y: 0.95, z: p.z - 0.26 }), 'Pick up the dining tumbler');
walk(3.30, 6.43); walk(3.65, 6.42); walk(3.65, 7.56);
walk(2.76, 9.04);
assert.ok(simulation.tumbler.held && roomAt(simulation.tumbler.x, simulation.tumbler.z).id === 'kitchen');
assert.ok(simulation.drop({ x: p.x, y: 1.12, z: p.z + .44 }));
for (let i = 0; i < 180; i++) frame({});
assert.ok(simulation.tumbler.settled, 'Released tumbler settles on kitchen granite');
assert.ok(Math.abs(simulation.tumbler.y - (0.90 + simulation.tumbler.height / 2)) < .008);
assert.ok(simulation.tumbler.z > 9.29, 'Cup sits inside the actual counter edge');

walk(2.00, 8.76); toggle('kitchen-tap');
walk(3.65, 7.56); walk(3.65, 6.28);
walk(spawn.x, spawn.z);

assert.deepEqual([...visited].sort(), rooms.map(r => r.id).sort());
assert.deepEqual([...reached].sort(), [...actions.keys()].sort());
assert.ok(p.grounded && Math.abs(p.y) < 1e-4);
console.log('PASS Continuous walk from production spawn through all ' + visited.size + ' rooms, both operable doors and all ' + reached.size + ' furniture/fixture actions (' + simulation.boxes.length + ' production colliders), carrying the dining tumbler to kitchen granite and returning to spawn');

// Start with a sleeping cup in the arc of the real hinged leaf. Measure its
// center independently in the visible panel's local frame on every sample.
for (const [id, z, side] of [['bed-door',3.35,-1],['bath-door',5.55,1]]) {
  const a = actions.get(id), box = simulation.boxes.find(b => b.id === id);
  const leaf = scene.getObjectByName(id === 'bed-door' ? 'Bedroom door hinged leaf' : 'Bathroom door hinged leaf');
  for (const hz of [30,60,120]) {
    const tick = () => simulation.advance(1/hz);
    simulation.placePlayer({x:4,z});
    for (const opening of [false,true]) {
      a.onChange(!opening, true);
      const x = 5 + .61*Math.SQRT1_2, cupZ = leaf.position.z + side*.61*Math.SQRT1_2;
      const cup = simulation.spawnTumbler({x,y:.075,z:cupZ});
      for (let i=0;i<2*hz;i++) tick();
      assert.ok(cup.settled,'Tumbler must be asleep before the hinge moves');
      a.onChange(opening);
      const local = new T.Vector3();
      let nearest=Infinity;
      for (let i=0;i<2*hz;i++) {
        tick();
        leaf.worldToLocal(local.set(cup.x,cup.y,cup.z));
        const offX = Math.abs(local.x - box.w/2) - box.w/2;
        const offZ = Math.abs(local.z) - box.d/2;
        nearest = Math.min(nearest,Math.hypot(Math.max(0,offX),Math.max(0,offZ)) + Math.min(0,Math.max(offX,offZ)));
      }
      assert.ok(nearest>.014, id+' passed through the cup at '+hz+' Hz: '+nearest);
      const travelled = Math.hypot(cup.x-x,cup.z-cupZ);
      assert.ok(travelled>.16 && travelled<1.6,'Door must push the loose cup a bounded distance');
      for (let i=0;i<10*hz;i++) tick();
      assert.ok(cup.settled && cup.y>.026 && cup.y<.08, 'Pushed tumbler must settle on the floor');
      assert.ok(Math.abs(leaf.rotation.y-(opening?side*.035:-side*Math.PI/2))<.003);
      console.log('PASS '+id+' '+(opening?'opening':'closing')+' pushes sleeping cup at '+hz+' Hz, displacement '+(travelled*100).toFixed(1)+' cm');
    }
  }

  // Pause against a person standing in the swept volume, then finish after
  // they clear it. The leaf must keep its collision and visual poses together.
  simulation.placePlayer({x:5+.60*Math.SQRT1_2,z:leaf.position.z+side*.60*Math.SQRT1_2});
  a.onChange(true,true); a.onChange(false);
  for (let i=0;i<240;i++) simulation.advance(1/120);
  const halted=leaf.rotation.y;
  assert.ok(Math.abs(halted)>.06 && Math.abs(halted)<1.4,'Door failed to stop before Ari');
  for (let i=0;i<30;i++) simulation.advance(1/60);
  assert.equal(leaf.rotation.y,halted);
  assert.equal(simulation.querySolid(simulation.player),null);
  simulation.placePlayer({x:4,z});
  for (let i=0;i<90;i++) simulation.advance(1/60);
  assert.ok(Math.abs(Math.abs(leaf.rotation.y)-Math.PI/2)<.003);
  console.log('PASS '+id+' waits for Ari to clear the arc and resumes');
}

let seed = 0x415249;
function random() { seed = (Math.imul(seed,1664525)+1013904223)>>>0; return seed / 4294967296; }
let samples = 0;
for (const [x,z] of [[3.3,4.25],[5.78,2.5],[6.23,5.53],[3.65,7.56]]) {
  simulation.placePlayer({x,z});
  let clock=0,nextInput=0,input={};
  while (clock<300) {
    if (clock>=nextInput) {
      const angle=random()*2*Math.PI, strength=random();
      input={x:strength*Math.cos(angle),z:strength*Math.sin(angle),run:random()>.46};
      nextInput=clock+.18+random()*1.1;
    }
    const dt=[1/15,1/24,1/30,1/60,1/120,1/144,.20][Math.floor(random()*7)];
    const previous={x:p.x,z:p.z};
    simulation.advance(dt,input); clock+=dt; samples++;
    assert.ok(rooms.some(r=>p.x>=r.x0&&p.x<=r.x1&&p.z>=r.z0&&p.z<=r.z1),'Ari left the apartment');
    assert.ok(p.y>=-1e-5 && p.y<.17 && Number.isFinite(p.speed));
    assert.ok(Math.hypot(p.x-previous.x,p.z-previous.z)<=2.71*(dt+1/120)+.002,'Unexpected positional jump');
    const hit=simulation.querySolid(p,p.radius-.001);
    assert.ok(!hit,'Ari penetrated '+hit?.id+' at '+[p.x,p.y,p.z]+' on sample '+samples);
  }
}
console.log('PASS Seeded 20 simulated minutes across four starts, '+samples+' mixed-rate frames including 200 ms stalls');
