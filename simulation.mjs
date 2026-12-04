import { Body, Box, Cylinder, Plane, SAPBroadphase, Vec3, World } from './vendor/cannon-es.mjs';

const DT = 1 / 120;
const GRAVITY = 9.81;
const RADIUS = 0.225;
const HEIGHT = 68 * .0254; // Barefoot stature in metres.
const STEP_UP = 0.16;
const EPSILON = 0.00001;
const CUP_RADIUS = 0.038;
const CUP_HEIGHT = 0.118;
const SOLID = 1, PERSON = 2, PROP = 4;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function validPoint(p) {
  return p && Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z);
}

// Transform the point into the box's horizontal frame. The yaw convention
// matches THREE.Object3D.rotation.y.
function horizontalContact(box, x, z, radius) {
  const dx = x - box.x, dz = z - box.z;
  const lx = box.cos * dx - box.sin * dz, lz = box.sin * dx + box.cos * dz;
  if (Math.abs(lx) >= box.w * 0.5 + radius || Math.abs(lz) >= box.d * 0.5 + radius) return null;
  const ex = lx - clamp(lx, -box.w * 0.5, box.w * 0.5);
  const ez = lz - clamp(lz, -box.d * 0.5, box.d * 0.5);
  const distance = Math.hypot(ex, ez);
  if (distance >= radius) return null;
  let nx, nz, depth;
  if (distance > EPSILON) {
    nx = ex / distance;
    nz = ez / distance;
    depth = radius - distance;
  } else {
    const roomX = box.w * 0.5 - Math.abs(lx);
    const roomZ = box.d * 0.5 - Math.abs(lz);
    nx = roomX < roomZ ? Math.sign(lx) || 1 : 0;
    nz = roomX < roomZ ? 0 : Math.sign(lz) || 1;
    depth = Math.min(roomX, roomZ) + radius;
  }
  return { x: box.cos * nx + box.sin * nz, z: -box.sin * nx + box.cos * nz, depth };
}

function segmentFraction(box, a, b, radius, allowExit) {
  const ax = a.x - box.x, az = a.z - box.z, dx = b.x - a.x, dz = b.z - a.z;
  let enter = 0, leave = 1;
  const axes = [
    [box.cos * ax - box.sin * az, box.cos * dx - box.sin * dz, box.w * 0.5 + radius],
    [a.y - box.y, b.y - a.y, box.h * 0.5 + radius],
    [box.sin * ax + box.cos * az, box.sin * dx + box.cos * dz, box.d * 0.5 + radius]
  ];
  if(allowExit && axes.every(([p,,h])=>Math.abs(p)<=h+EPSILON)){
    // Surface contact from the previous skin solve may be a fraction of a
    // millimetre inside. Permit a tangential slide or escape by the near face.
    const face=axes.reduce((a,b)=>a[2]-Math.abs(a[0])<b[2]-Math.abs(b[0])?a:b);
    if(Math.sign(face[0])*face[1]>=-1e-9)return 1;
  }
  for (const [from, delta, half] of axes) {
    if (Math.abs(delta) < EPSILON) {
      if (Math.abs(from) > half) return 1;
      continue;
    }
    const t1 = (-half - from) / delta, t2 = (half - from) / delta;
    enter = Math.max(enter, Math.min(t1, t2));
    leave = Math.min(leave, Math.max(t1, t2));
    if (enter > leave) return 1;
  }
  return enter;
}

function updateBoxFrame(box) {
  if (box.cachedYaw !== box.yaw) {
    box.cos = Math.cos(box.yaw);
    box.sin = Math.sin(box.yaw);
    box.cachedYaw = box.yaw;
  }
}

export class ApartmentSimulation {
  constructor(start = { x: 0, y: 0, z: 0 }) {
    this.world = new World({ gravity: new Vec3(0, -GRAVITY, 0), allowSleep: true });
    this.world.broadphase = new SAPBroadphase(this.world);
    this.world.defaultContactMaterial.friction = 0.44;
    this.world.defaultContactMaterial.restitution = 0.14;
    this.world.solver.iterations = 14;
    this.boxes = [];
    this.movingBoxes = new Map();
    this.timeBank = 0;
    this.player = {};
    this.previousPlayer = {x: 0, z: 0};
    this.placePlayer(start);
    this.tumbler = null;
    this.cupBody = null;

    const floor = new Body({ mass: 0, shape: new Plane(), collisionFilterGroup: SOLID, collisionFilterMask: PROP });
    floor.quaternion.setFromEuler(-Math.PI * 0.5, 0, 0);
    this.world.addBody(floor);
    this.playerBody = new Body({
      type: Body.KINEMATIC,
      shape: new Cylinder(RADIUS, RADIUS, HEIGHT, 14),
      collisionFilterGroup: PERSON, collisionFilterMask: PROP, allowSleep: false
    });
    this.world.addBody(this.playerBody);
  }

  placePlayer({ x, y = 0, z }) {
    this.timeBank = 0;
    this.previousPlayer.x = x;
    this.previousPlayer.z = z;
    Object.assign(this.player, {
      x, y, z, vx: 0, vy: 0, vz: 0, speed: 0, grounded: y <= EPSILON,
      radius: RADIUS, height: HEIGHT
    });
    return this.player;
  }

  // A collider is a box center and full dimensions in meters. Its center,
  // yaw and enabled flag may be animated directly (e.g. a hinged door).
  addBox({ id, x, y, z, w, h, d, yaw = 0, enabled = true, blocksPlayer = true, blocksProps = true, blocksCamera = true }) {
    if (![x, y, z, w, h, d, yaw].every(Number.isFinite) || Math.min(w, h, d) <= 0) {
      throw new RangeError('A solid needs a finite center, angle and positive dimensions');
    }
    const body = new Body({
      mass: 0, shape: new Box(new Vec3(w / 2, h / 2, d / 2)),
      collisionFilterGroup: SOLID, collisionFilterMask: blocksProps && enabled ? PROP : 0
    });
    const box = { id, x, y, z, w, h, d, yaw, enabled, blocksPlayer, blocksProps, blocksCamera, body };
    this.boxes.push(box);
    this.syncBox(box);
    this.world.addBody(body);
    return box;
  }

  removeBox(idOrBox) {
    const index = this.boxes.findIndex(box => box === idOrBox || box.id === idOrBox);
    if (index < 0) return false;
    this.world.removeBody(this.boxes[index].body);
    this.movingBoxes.delete(this.boxes[index]);
    this.boxes.splice(index, 1);
    return true;
  }

  animateBox(box, advancePose) {
    box.body.type = Body.KINEMATIC;
    box.body.allowSleep = false;
    this.syncBox(box);
    this.movingBoxes.set(box, advancePose);
  }

  syncBox(box) {
    updateBoxFrame(box);
    const body = box.body;
    body.collisionFilterMask = box.blocksProps && box.enabled ? PROP : 0;
    if (body.position.x === box.x && body.position.y === box.y && body.position.z === box.z && box.bodyYaw === box.yaw) return;
    body.position.set(box.x, box.y, box.z);
    body.quaternion.setFromEuler(0, box.yaw, 0);
    body.aabbNeedsUpdate = true;
    box.bodyYaw = box.yaw;
    this.world.broadphase.dirty = true;
  }

  castSegment(a, b, radius = 0, { ignoreIds = [], filter = 'blocksCamera', allowExit=false } = {}) {
    let nearest = 1;
    const minX=Math.min(a.x,b.x),maxX=Math.max(a.x,b.x),minY=Math.min(a.y,b.y),maxY=Math.max(a.y,b.y);
    const minZ=Math.min(a.z,b.z),maxZ=Math.max(a.z,b.z);
    if (a.y >= radius && b.y < radius) nearest = (a.y - radius) / (a.y - b.y);
    for (const box of this.boxes) {
      if (!box.enabled || !box[filter]) continue;
      if (ignoreIds instanceof Set ? ignoreIds.has(box.id) : ignoreIds.includes(box.id)) continue;
      updateBoxFrame(box);
      // Most segments travel only a few millimetres. Reject disjoint bounds
      // before testing each oriented slab, including the rotated radius padding.
      const halfY=box.h/2+radius;
      if(maxY<box.y-halfY || minY>box.y+halfY)continue;
      const halfW=box.w/2+radius,halfD=box.d/2+radius,c=Math.abs(box.cos),s=Math.abs(box.sin);
      const halfX=c*halfW+s*halfD,halfZ=s*halfW+c*halfD;
      if(maxX<box.x-halfX || minX>box.x+halfX || maxZ<box.z-halfZ || minZ>box.z+halfZ)continue;
      nearest = Math.min(nearest, segmentFraction(box, a, b, radius, allowExit));
      if(nearest===0)return 0;
    }
    return nearest;
  }

  // Height of a walkable surface directly below a sole sample. The body
  // cylinder can already overlap a threshold while a trailing foot is on tile.
  supportHeightAt(x, z, maximum, approach=0, filter='blocksPlayer', radius=0) {
    let height = 0;
    for (const box of this.boxes) {
      const top = box.y + box.h/2;
      if (!box.enabled || !box[filter] || top <= height || top > maximum) continue;
      const dx=x-box.x, dz=z-box.z;
      const ex=Math.max(0,Math.abs(box.cos*dx-box.sin*dz)-box.w/2);
      const ez=Math.max(0,Math.abs(box.sin*dx+box.cos*dz)-box.d/2);
      if(ex>approach+radius || ez>approach+radius)continue;
      const edge=Math.max(0,Math.hypot(ex,ez)-radius);
      if(edge===0){height=top;continue;}
      // Raise the swing foot smoothly before the edge and lower it beyond
      // the edge. Geometric queries use approach=0 and see the exact tread.
      if(edge<approach){
        const t=edge/approach;
        height=Math.max(height,top*(1-t*t*(3-2*t)));
      }
    }
    return height;
  }

  querySolid(point, radius = RADIUS, height = HEIGHT) {
    return this.boxes.find(box => {
      if (!box.enabled || !box.blocksPlayer || point.y >= box.y + box.h / 2 - EPSILON || point.y + height <= box.y - box.h / 2 + EPSILON) return false;
      updateBoxFrame(box);
      return Boolean(horizontalContact(box, point.x, point.z, radius));
    }) || null;
  }

  spawnTumbler(position) {
    if (!validPoint(position)) throw new TypeError('The tumbler needs its world-space center');
    if (this.cupBody) this.world.removeBody(this.cupBody);
    this.cupBody = new Body({
      mass: 0.125, shape: new Cylinder(CUP_RADIUS, CUP_RADIUS * 0.79, CUP_HEIGHT, 16),
      position: new Vec3(position.x, position.y, position.z),
      collisionFilterGroup: PROP, collisionFilterMask: SOLID | PERSON | PROP,
      angularDamping: 0.12, linearDamping: 0.025, sleepSpeedLimit: 0.32, sleepTimeLimit: 0.45
    });
    this.world.addBody(this.cupBody);
    this.tumbler = {
      x: position.x, y: position.y, z: position.z, vx: 0, vy: 0, vz: 0, held: false, settled: false,
      radius: CUP_RADIUS, height: CUP_HEIGHT, quaternion: this.cupBody.quaternion
    };
    return this.tumbler;
  }

  pickup(hand, maxDistance = 1.05) {
    const cup = this.tumbler;
    if (!cup || cup.held || !validPoint(hand)) return false;
    if (Math.hypot(hand.x - cup.x, hand.y - cup.y, hand.z - cup.z) > maxDistance) return false;
    if (this.castSegment(hand, cup, 0, { filter: 'blocksProps' }) < 0.999) return false;
    this.world.removeBody(this.cupBody);
    cup.held = true;
    cup.settled = false;
    this.cupBody.quaternion.set(0, 0, 0, 1);
    this.cupBody.velocity.setZero();
    this.cupBody.angularVelocity.setZero();
    this.followHand(hand);
    return true;
  }

  constrainCup(hand, result) {
    const shoulder = { x: this.player.x, y: this.player.y + 1.30, z: this.player.z };
    const t = this.castSegment(shoulder, hand, CUP_HEIGHT / 2, { filter: 'blocksProps' });
    result.x = shoulder.x + (hand.x - shoulder.x) * t;
    result.y = shoulder.y + (hand.y - shoulder.y) * t;
    result.z = shoulder.z + (hand.z - shoulder.z) * t;
    return result;
  }

  followHand(hand, orientation) {
    if (!validPoint(hand)) return;
    const cup = this.constrainCup(hand,this.tumbler);
    cup.vx = cup.vy = cup.vz = 0;
    this.cupBody.position.set(cup.x, cup.y, cup.z);
    if (orientation) this.cupBody.quaternion.copy(orientation);
  }

  drop(hand, velocity = { x: 0, y: 0, z: 0 }) {
    if (!this.tumbler?.held) return false;
    this.followHand(hand);
    const body = this.cupBody;
    body.velocity.set(velocity.x || 0, velocity.y || 0, velocity.z || 0);
    body.angularVelocity.set(body.velocity.z * 0.7, 0, -body.velocity.x * 0.7);
    body.aabbNeedsUpdate = true;
    this.world.addBody(body);
    body.wakeUp();
    this.tumbler.held = false;
    this.copyCupState();
    return true;
  }

  copyCupState() {
    const body = this.cupBody, cup = this.tumbler;
    cup.x = body.position.x;
    cup.y = body.position.y;
    cup.z = body.position.z;
    cup.vx = body.velocity.x;
    cup.vy = body.velocity.y;
    cup.vz = body.velocity.z;
    cup.settled = body.sleepState === Body.SLEEPING;
  }

  advance(frameDt, input = {}) {
    // An inactive tab can resume minutes later. Catch up through ordinary
    // frame stalls but discard paused wall-clock time.
    this.timeBank += clamp(Number.isFinite(frameDt) ? frameDt : 0, 0, 0.25);
    while (this.timeBank + 1e-10 >= DT) {
      this.timeBank -= DT;
      this.step(input);
    }
    return this.player;
  }

  // Draw between the last two collision-resolved positions. A display frame may
  // contain zero, one or several physics ticks, even during a steady walk.
  samplePlayerXZ(out) {
    const alpha = clamp(this.timeBank / DT, 0, 1);
    out.x = this.previousPlayer.x + (this.player.x - this.previousPlayer.x) * alpha;
    out.z = this.previousPlayer.z + (this.player.z - this.previousPlayer.z) * alpha;
    return out;
  }

  step(input) {
    this.previousPlayer.x = this.player.x;
    this.previousPlayer.z = this.player.z;
    for (const box of this.boxes) this.syncBox(box);
    // Drive hinges at the same rate as the loose prop. A kinematic body with
    // surface velocity can wake, tip and push a sleeping cup on contact.
    for (const [box, advancePose] of this.movingBoxes) {
      const yaw = box.yaw, body = box.body;
      advancePose(DT);
      updateBoxFrame(box);
      body.velocity.set((box.x-body.position.x)/DT, (box.y-body.position.y)/DT, (box.z-body.position.z)/DT);
      body.angularVelocity.set(0, (box.yaw-yaw)/DT, 0);
    }
    const p = this.player;
    if (input.locked) {
      p.vx = p.vy = p.vz = p.speed = 0;
    } else {
      this.movePlayer(input);
    }
    this.playerBody.position.set(p.x, p.y + HEIGHT / 2, p.z);
    this.playerBody.velocity.set(p.vx, p.vy, p.vz);
    this.playerBody.aabbNeedsUpdate = true;
    if (this.tumbler?.held) this.followHand(input.hand);
    if (this.looseHousehold || this.tumbler && !this.tumbler.held) {
      this.world.step(DT);
      if(this.tumbler && !this.tumbler.held)this.copyCupState();
    }
  }

  movePlayer({ x = 0, z = 0, run = false, limitStep }) {
    const p = this.player;
    const amount = Math.hypot(x, z);
    const targetScale = (run ? 2.7 : 1.43) / Math.max(1, amount);
    const diffX = x * targetScale - p.vx, diffZ = z * targetScale - p.vz;
    const diff = Math.hypot(diffX, diffZ);
    const maxChange = (amount > 0.01 ? 5.8 : 8.5) * DT;
    const ratio = diff > maxChange ? maxChange / diff : 1;
    p.vx += diffX * ratio;
    p.vz += diffZ * ratio;
    const oldX = p.x, oldZ = p.z;
    if(limitStep){
      const {dx,dz}=limitStep(p,p.vx*DT,p.vz*DT);
      p.vx=dx/DT;p.vz=dz/DT;
    }
    p.x += p.vx * DT;
    p.z += p.vz * DT;

    // Each tick travels at most 2.3 cm, substantially less than the player's
    // radius. Resolve contacts in the box's local frame to preserve wall slide.
    const maxSupport = p.y + (p.grounded ? STEP_UP : 0) + EPSILON;
    let support = 0;
    for (let pass = 0; pass < 8; pass++) {
      let changed = false;
      for (const box of this.boxes) {
        if (!box.enabled || !box.blocksPlayer) continue;
        const top = box.y + box.h / 2, bottom = box.y - box.h / 2;
        if (top <= maxSupport || bottom >= p.y + HEIGHT - EPSILON) continue;
        const hit = horizontalContact(box, p.x, p.z, RADIUS);
        if (!hit) continue;
        p.x += hit.x * (hit.depth + EPSILON);
        p.z += hit.z * (hit.depth + EPSILON);
        const toward = p.vx * hit.x + p.vz * hit.z;
        if (toward < 0) {
          p.vx -= toward * hit.x;
          p.vz -= toward * hit.z;
        }
        changed = true;
      }
      if (!changed) break;
      // In a narrowing gap, a second contact can undo the first. Keep the
      // last feasible position if projections still conflict this tick.
      if (pass===7 && this.querySolid({x:p.x,y:maxSupport,z:p.z},RADIUS,HEIGHT-(maxSupport-p.y))) {
        p.x=oldX; p.z=oldZ; p.vx=0; p.vz=0;
      }
    }
    for (const box of this.boxes) {
      const top = box.y + box.h / 2;
      if (!box.enabled || !box.blocksPlayer || top <= support || top > maxSupport) continue;
      if (horizontalContact(box, p.x, p.z, RADIUS)) support = top;
    }
    p.vy -= GRAVITY * DT;
    p.y += p.vy * DT;
    p.grounded = p.y <= support + EPSILON;
    if (p.grounded) { p.y = support; p.vy = 0; }
    p.speed = Math.hypot(p.x - oldX, p.z - oldZ) / DT;
  }
}
