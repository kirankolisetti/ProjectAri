import assert from 'node:assert/strict';
import {bootLocalGame, element, press, tap, ticks, snap} from './local-game.mjs';
import {enduranceRoute} from './endurance-route.mjs';

await bootLocalGame();
element('start').click();
ticks(2);
const qa = window.apartmentQA;
function reset() {
  tap('Escape');
  element('reset').click();
  ticks(2);
}

// The rig and follow camera should cover speed × elapsed time on clear tile,
// including frames that fall between or span several 120 Hz physics ticks.
for (const periodsMs of [[1000/144], [14.7, 18.6, 16.7]]) {
  press('KeyW',true);
  let root = qa.pose().root, camera = snap().camera, elapsed = 0, samples = 0;
  for (let frame=0; elapsed<1.3; frame++) {
    const dt = periodsMs[frame % periodsMs.length]/1000;
    ticks(1, 1/dt);
    elapsed += dt;
    const pose = qa.pose(), nextCamera = snap().camera;
    if (elapsed>.35 && pose.speed>1.425) {
      for (const [previous, current] of [[root,pose.root], [camera,nextCamera]]) {
        const speed = Math.hypot(current[0]-previous[0],current[2]-previous[2])/dt;
        assert.ok(Math.abs(speed-pose.speed)<.005, 'Steady forward motion changed speed between physics ticks');
      }
      samples++;
    }
    root = pose.root;
    camera = nextCamera;
  }
  assert.ok(samples>=50, 'Missing steady walk samples');
  press('KeyW',false);
  reset();
}

// Sample both support changes on a straight 60 Hz walk. A sharp reversal
// of hip velocity at either change also jolts the eyes in world space.
press('KeyW',true);
let previous, previousHipVelocity, previousEyeVelocity, handoffFrames=0;
for (let frame=0; frame<81; frame++) {
  ticks(1);
  const pose=qa.pose();
  if (previous) {
    const hipVelocity=(pose.hips[1]-previous.hips[1])*60;
    const eyeVelocity=(pose.eyes[1]-previous.eyes[1])*60;
    const phase=previous.phase%0.5;
    if (frame>23 && pose.speed>1.425 && Math.min(phase,.5-phase)<.035) {
      assert.ok(Math.abs(hipVelocity-previousHipVelocity)<.11, 'Hips jolted at foot contact');
      assert.ok(Math.abs(eyeVelocity-previousEyeVelocity)<.11, 'Eye height jolted at foot contact');
      handoffFrames++;
    }
    previousHipVelocity=hipVelocity;
    previousEyeVelocity=eyeVelocity;
  }
  previous=pose;
}
assert.ok(handoffFrames>=4, 'Missing support-change samples');
press('KeyW',false);
reset();

// The opening trip rounds two corners before the first kitchen pickup. Both
// are transit points, while the hand interaction needs a stationary approach.
const corners = [[3.15,5.65],[3.16,6.43]];
// The desktop capture included an active controller sending full stick input
// while the automated driver held WASD. Exercise that same combination.
document.documentElement.dataset.endurance='endurance';
const pad={connected:true,axes:[.25,-1,1,0],buttons:Array.from({length:16},()=>({pressed:false}))};
Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>[pad]});
const speeds = corners.map(()=>[]);
let elapsed = 0, atPickup = false;
const route = enduranceRoute({
  qa, snap, now:()=>elapsed, key:press, tap,
  mark(name,outcome) { if(name==='acquire tumbler' && outcome==='attempt') atPickup=true; }
}, {heroOnly:true});
while (elapsed<6) {
  route.next();
  if (atPickup) break;
  ticks(1);
  elapsed += 1/60;
  const p = snap().player;
  corners.forEach(([x,z],i)=>{
    if (Math.hypot(p.x-x,p.z-z)<.19) speeds[i].push(p.speed);
  });
}
assert.ok(atPickup && snap().player.speed<.14, 'Missed the stop at the kitchen pickup');
for (const samples of speeds) {
  assert.ok(samples.length && Math.min(...samples)>.55, 'Ari stopped at a through-waypoint');
}
route.return();
console.log('PASS continuous walking, follow camera and through-waypoint speed');
