import assert from 'node:assert/strict';
import { ApartmentSimulation } from '../simulation.mjs';

function tick(sim, seconds, input = {}, hz = 60) {
  for (let i = 0; i < Math.round(seconds * hz); i++) sim.advance(1 / hz, input);
}

function near(actual, expected, tolerance, label) {
  assert.ok(Math.abs(actual - expected) <= tolerance, label + ' expected ' + expected + ', received ' + actual);
}

function divider(sim) {
  // A 90 cm opening between two thin wall leaves, with a lintel above.
  for (const sign of [-1, 1]) {
    sim.addBox({ id: 'jamb' + sign, x: 1.725 * sign, y: 1.45, z: 0, w: 2.55, h: 2.9, d: 0.08 });
  }
  sim.addBox({ id: 'lintel', x: 0, y: 2.55, z: 0, w: 0.9, h: 0.70, d: 0.08 });
}

function test(name, run) {
  run();
  console.log('PASS ' + name);
}

test('Ari passes a 90 cm doorway and clears its lintel', () => {
  const sim = new ApartmentSimulation({ x: 0, z: -1.4 });
  divider(sim);
  tick(sim, 2, { z: 1 });
  assert.ok(sim.player.z > 1.15);
  near(sim.player.y, 0, 0.001, 'Floor contact');
});

test('Thin walls stop full-speed travel at every tested frame rate', () => {
  for (const hz of [12, 24, 30, 60, 120, 144]) {
    const sim = new ApartmentSimulation({ x: 1, z: -2 });
    divider(sim);
    tick(sim, 3, { z: 1, run: true }, hz);
    near(sim.player.z, -0.04 - sim.player.radius, 0.001, 'Wall stop at ' + hz + ' Hz');
    near(sim.player.speed, 0, 0.005, 'Fully blocked speed');
  }
});

test('Holding a diagonal input slides Ari past furniture', () => {
  const sim = new ApartmentSimulation({ x: 0, z: -1 });
  sim.addBox({ id: 'table', x: 0, y: 0.40, z: 0, w: 2, h: 0.80, d: 0.6 });
  tick(sim, 1, { x: 0.55, z: 1 });
  assert.ok(sim.player.x > 0.50 && sim.player.z < -0.52);
  tick(sim, 3, { x: 0.55, z: 1 });
  assert.ok(sim.player.x > 2 && sim.player.z > 1);
});

test('The shower step supports ascent and return to floor level', () => {
  const sim = new ApartmentSimulation({ x: 0, z: -1.0 });
  sim.addBox({ id: 'shower', x: 0, y: 0.05, z: 0.65, w: 1.2, h: 0.10, d: 1.3 });
  tick(sim, 1.1, { z: 1 });
  near(sim.player.y, 0.10, 0.001, 'Step-up height');
  tick(sim, 1.5, { z: -1 });
  near(sim.player.y, 0, 0.001, 'Step-down height');
  assert.ok(sim.player.grounded);
});

test('Acceleration, analogue diagonals, stopping and frame pacing are consistent', () => {
  const results = [];
  for (const hz of [24, 30, 60, 120, 144]) {
    const sim = new ApartmentSimulation({ x: 0, z: 0 });
    tick(sim, 2, { x: 1, z: -1 }, hz);
    near(sim.player.speed, 1.43, 0.001, 'Walk speed');
    tick(sim, 1, {}, hz);
    near(sim.player.speed, 0, 0.001, 'Stopped speed');
    results.push(sim.player.x);
  }
  for (const value of results) near(value, results[0], 1e-7, 'Final distance');
});

test('A moving door changes physical access and camera line of sight', () => {
  const sim = new ApartmentSimulation({ x: 0, z: -1 });
  divider(sim);
  const door = sim.addBox({ id: 'leaf', x: 0, y: 1.1, z: 0, w: 0.9, h: 2.2, d: 0.04 });
  const eye = { x: 0, y: 1.55, z: -1 }, behind = { x: 0, y: 1.55, z: 1 };
  near(sim.castSegment(eye, behind, 0.06), 0.46, 0.001, 'Camera clearance');
  tick(sim, 1, { z: 1 });
  assert.ok(sim.player.z < -0.24);
  door.x = -0.45; door.z = 0.45; door.yaw = Math.PI / 2;
  assert.equal(sim.castSegment(eye, behind, 0.06), 1);
  tick(sim, 1, { z: 1 });
  assert.ok(sim.player.z > 0.9);
  assert.equal(sim.querySolid({ x: -0.45, y: 0, z: 0.5 }).id, 'leaf');
  door.enabled = false;
  assert.equal(sim.querySolid({ x: -0.45, y: 0, z: 0.5 }), null);
});

test('Ari can pick up, carry and release a tumbler onto a tabletop', () => {
  const sim = new ApartmentSimulation({ x: -0.48, z: 0 });
  sim.addBox({ id: 'dining', x: 0.60, y: 0.39, z: 0, w: 1.20, h: 0.78, d: 0.80 });
  const hand = { x: 0.09, y: 1.11, z: 0 };
  sim.spawnTumbler({ x: 0.10, y: 0.95, z: 0 });
  tick(sim, 2);
  near(sim.tumbler.y, 0.78 + sim.tumbler.height / 2, 0.004, 'Cup on table');
  assert.ok(sim.tumbler.settled);
  assert.equal(sim.pickup({ x: -3, y: 1.1, z: 0 }), false);
  assert.ok(sim.pickup(hand));
  tick(sim, 0.5, { hand, x: 0, z: 0 });
  near(sim.tumbler.y, hand.y, 0.001, 'Held cup');
  assert.ok(sim.drop(hand, { x: 0.05, y: 0, z: 0 }));
  assert.equal(sim.drop(hand), false);
  tick(sim, 3);
  near(sim.tumbler.y, 0.78 + sim.tumbler.height / 2, 0.008, 'Cup settled again');
  assert.ok(sim.tumbler.settled);
});

test('Dropped steel tumbler falls, rotates and comes to rest on the floor', () => {
  const sim = new ApartmentSimulation({ x: -0.50, z: 0 });
  const hand = { x: 0.05, y: 1.13, z: 0 };
  sim.spawnTumbler(hand);
  assert.ok(sim.pickup(hand));
  assert.ok(sim.drop(hand, { x: 0.83, y: 0, z: 0.15 }));
  tick(sim, 0.25);
  near(sim.tumbler.y, 1.13 - 0.5 * 9.81 * 0.25 ** 2, 0.025, 'Free fall');
  assert.ok(Math.abs(sim.tumbler.quaternion.z) > 0.02);
  tick(sim, 9);
  assert.ok(sim.tumbler.y > 0.031 && sim.tumbler.y < 0.073);
  assert.ok(sim.tumbler.settled);
  assert.ok(sim.tumbler.x > hand.x);
});

test('Ari cannot pick up a tumbler through a closed panel', () => {
  const sim = new ApartmentSimulation({ x: 0, z: -0.50 });
  sim.addBox({ id: 'panel', x: 0, y: 0.95, z: 0, w: 0.9, h: 1.9, d: 0.03 });
  sim.spawnTumbler({ x: 0.10, y: 1, z: 0.19 });
  const hand = { x: 0.10, y: 1, z: -0.2 };
  assert.equal(sim.pickup(hand), false);
  sim.removeBox('panel');
  assert.ok(sim.pickup(hand));
});

test('Ari can remain anchored at a seat while released props keep falling', () => {
  const sim = new ApartmentSimulation({ x: -0.50, z: 0 });
  sim.spawnTumbler({ x: 0.30, y: 0.70, z: 0 });
  tick(sim, 2, { x: 1, locked: true });
  near(sim.player.x, -0.50, 0.001, 'Seated anchor');
  assert.ok(sim.tumbler.y < 0.07 && sim.tumbler.settled);
});
