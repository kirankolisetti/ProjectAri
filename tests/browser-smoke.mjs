import { runHandlingTour } from './handling-tour.mjs';
import { runPostureTour } from './posture-tour.mjs';
// This runner uses the same game, WebGL context and controls as the play page.
const selectedScenario=document.documentElement.dataset.endurance || new URLSearchParams(location.search).get('scenario');
if(selectedScenario==='endurance'||selectedScenario==='endurance-baseline'){
  import('./endurance-page.mjs').then(({startEndurance})=>startEndurance(selectedScenario));
}else runSmokeTest();

async function runSmokeTest() {
  const status = document.getElementById('qa-status');
  const details = document.getElementById('qa-result');
  const started = performance.now();
  const scenario = new URLSearchParams(location.search).get('scenario');
  const suite = {handling:'household-handling-v1',apartment:'apartment-tour-v1',tumbler:'apartment-tumbler-v1',posture:'apartment-posture-v1'}[scenario] || 'apartment-smoke-v1';
  const result = {suite, status: 'running', checks: []};
  window.projectAriSmoke = result;
  let stage = 'Load the apartment';
  let failure;
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
  const snap = () => window.apartmentQA?.snapshot();
  const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

  function update() {
    result.elapsedMs = Math.round(performance.now() - started);
    document.documentElement.dataset.qaStatus = result.status;
    status.textContent = result.status === 'running' ? stage : result.status.toUpperCase() + ' · ' + (result.message || result.checks.length + ' checks');
    details.textContent = JSON.stringify(result, null, 2);
  }
  function record(name, measured, pass=true) {
    result.checks.push({name, status: pass?'passed':'failed', ...measured});
    update();
  }
  const passed=record;
  function expect(value, message) {
    if (!value) throw new Error(message);
  }
  function checkBoot() {
    if (failure) throw failure;
    const error = document.getElementById('load-error');
    if (error && !error.hidden && error.textContent) throw new Error(error.textContent);
  }
  async function until(condition, timeout, message) {
    const deadline = performance.now() + timeout;
    do {
      checkBoot();
      const value = condition();
      if (value) return value;
      await delay(40);
    } while (performance.now() < deadline);
    throw new Error(document.hidden ? 'The test page was hidden and the browser suspended gameplay.' : message);
  }
  function key(code, down) {
    const key = code === 'Escape' ? code : code.slice(3).toLowerCase();
    window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', {key, code, bubbles: true, cancelable: true}));
  }
  function tap(code) { key(code, true); key(code, false); }
  function escape() { tap('Escape'); }

  async function apartmentRoute(start, moved) {
    // The opening W walk gives the world-space forward vector for this camera.
    const length = distance(start, moved);
    let fx = (moved.x - start.x) / length, fz = (moved.z - start.z) / length;
    const heldKeys = new Set();
    function setKey(code, down) {
      if (heldKeys.has(code) === down) return;
      key(code, down);
      if (down) heldKeys.add(code); else heldKeys.delete(code);
    }
    async function walk(x, z) {
      try {
        await until(() => {
          const p = snap().player;
          if (Math.hypot(x - p.x, z - p.z) < .10 && p.speed < .15) return true;
          const dx = x - p.x - Math.sign(p.vx) * p.vx ** 2 / 17;
          const dz = z - p.z - Math.sign(p.vz) * p.vz ** 2 / 17;
          const forward = dx * fx + dz * fz, right = -dx * fz + dz * fx;
          setKey('KeyW', forward > .05); setKey('KeyS', forward < -.05);
          setKey('KeyD', right > .05); setKey('KeyA', right < -.05);
        }, 8000, 'Could not walk to (' + x + ', ' + z + ') in 8 seconds.');
      } catch(error) {
        throw new Error(error.message+' Last player position '+JSON.stringify(snap().player)+', loose objects '+JSON.stringify(snap().items)+', carry '+JSON.stringify(window.apartmentQA?.heldPose?.()));
      } finally {
        for (const code of heldKeys) setKey(code, false);
      }
    }
    async function interactWith(id) {
      await until(() => snap().action === id && !document.getElementById('interact').hidden,
        4000, 'Expected '+id+' at '+JSON.stringify(snap().player)+'; available '+snap().action+'; object '+JSON.stringify(snap().items?.[id]));
      tap('KeyE');
    }
    const carrying = () => snap().held && !document.getElementById('drink').hidden;
    const metres = value => Number(value.toFixed(3));
    if(scenario==='handling'){await runHandlingTour({walk,interactWith,tap,key,until,delay,snap,record,stage:name=>{stage=name;update();}});return;}
    if(scenario==='posture') {
      await runPostureTour({walk,interactWith,tap,key,until,delay,snap,record,stage:name=>{stage=name;update();}});
      return;
    }

    stage = 'Walk to the dining table and pick up the tumbler'; update();
    await walk(3.15, 5.65); await walk(3.16, 6.43); await walk(1.66, 6.44);
    await interactWith('tumbler');
    await until(carrying, 5000, 'E did not complete the pickup.');
    passed('Pick up the steel tumbler with E', {room: snap().room});

    stage = 'Carry the tumbler, drink and return to idle'; update();
    await walk(2.70, 6.42);
    const carry = snap().tumblerHeight;
    tap('KeyF');
    const peak = await until(() => { const s = snap(); return s.held && s.sip >= .98 && s; },
      5000, 'F did not raise the held tumbler for a drink.');
    const grip=window.apartmentQA.tumblerContact();
    expect(grip.padErrorMm<1.5 && grip.penetrationMm<1.5 && grip.oppositionDeg>110,
      'The skinned thumb and fingertips must physically oppose one another on the metal.');
    passed('Thumb and four finger pads contact the tilted tumbler',grip);
    await until(() => !snap().sipping && carrying(), 5000, 'The drinking animation did not recover.');
    const recovered = snap().tumblerHeight;
    if(scenario==='apartment')expect(peak.ariVisible,'Third-person camera hid Ari during the standing sip.');
    expect(peak.tumblerHeight - carry > .32 && Math.abs(recovered - carry) < .07,
      'The cup must rise at least 0.32 m and return within 0.07 m of its carry height.');
    passed('Drink with F and return the cup to carry', {riseM: metres(peak.tumblerHeight - carry), returnErrorM: metres(Math.abs(recovered - carry))});

    stage = 'Set the tumbler on the dining table'; update();
    await walk(2.70, 4.43); await walk(1.34, 4.43);
    await interactWith('place-dining');
    const release = await until(() => { const s = snap(); return !s.held && s; }, 5000, 'E did not release the cup on the table.');
    await until(() => snap().action === 'tumbler', 4000, 'The placed tumbler did not become available for pickup.');
    const rest = snap().tumblerHeight;
    await delay(350);
    expect(Math.abs(rest - .819) < .02 && Math.abs(snap().tumblerHeight - rest) < .003,
      'The released cup did not settle on the dining tabletop.');
    passed('Place the tumbler on the table and settle', {releaseHeightM: metres(release.tumblerHeight), restingHeightM: metres(rest)});

    stage = 'Pick up the placed tumbler'; update();
    await interactWith('tumbler');
    await until(carrying, 5000, 'E could not pick up the placed tumbler.');
    passed('Pick up the tumbler again');
    if (scenario !== 'apartment') return;

    async function toggle(id) {
      const previous=snap().actions[id];
      await interactWith(id);
      await until(()=>snap().actions[id]!==previous && !snap().busy,8000,'Could not finish operating '+id);
    }
    async function roundTrip(id,x,z) {
      stage='Operate '+id+' in both directions'; update();
      const contacts=[];
      for(let i=0;i<2;i++){
        await walk(x,z);await toggle(id);
        if(id.endsWith('-door'))continue;
        const contact=window.apartmentQA.fixtureContact();
        expect(contact?.id===id && contact.on===snap().actions[id] && contact.hand==='right' &&
          contact.changeGapMm<=6 && contact.maxDrivenGapMm<=6 && contact.changedTime>contact.contactTime,
          'Missing pad contact before changing '+id);
        contacts.push({on:contact.on,gapMm:+contact.changeGapMm.toFixed(2),strokeMs:Math.round(1000*(contact.changedTime-contact.contactTime))});
      }
      passed(stage,{room:snap().room,...(contacts.length?{contacts}:{})});
    }
    async function sitAndDrink(id) {
      stage='Sit, drink and stand at the '+id; update();
      await interactWith(id);
      await until(()=>snap().seat===id && snap().seatAmount===1 && carrying(),6000,'Seat approach failed');
      tap('KeyF');
      await until(()=>snap().sip>.95,4000,'Seated drink did not reach the peak');
      expect(snap().ariVisible,'Third-person camera hid Ari while drinking on the '+id);
      await until(()=>!snap().sipping,4000,'Seated sip did not finish');
      tap('KeyE');
      await until(()=>!snap().seat && !snap().busy && carrying(),5000,'Standing up lost the cup');
      passed(stage,{room:snap().room});
    }
    await walk(2.70,4.43);await walk(2.65,3.49);await walk(1.45,3.53);await walk(1.36,3.21);
    await sitAndDrink('sofa');
    await walk(1.46,3.53);await walk(3.50,3.52);
    await roundTrip('bed-door',4.39,3.35);
    await walk(5.80,3.35);await walk(5.90,1.92);await sitAndDrink('bed');
    stage='Cancel a switch reach, then operate it with the cup in the other hand';update();
    await walk(5.58,2.45);
    const fanBefore=snap().actions['bed-fan'];
    await interactWith('bed-fan');
    await until(()=>{const reach=window.apartmentQA.fixtureReach();return reach?.time>.08 && !reach.applied},4500,'No cancellable switch approach');
    key('KeyS',true);await delay(120);key('KeyS',false);
    await until(()=>!snap().busy,2500,'Canceled switch stayed busy');
    expect(snap().actions['bed-fan']===fanBefore && snap().held,'Canceled approach changed fan or cup');
    passed('Cancel before touching the fan switch');
    await walk(5.58,2.45);
    // The same world-space target must also work with the shoulder camera hidden.
    const viewHeading=window.apartmentQA.pose().yaw;
    tap('KeyC');await toggle('bed-fan');tap('KeyC');
    // First person adopts Ari's heading. Steering after leaving it uses that heading.
    fx=Math.sin(viewHeading);fz=Math.cos(viewHeading);
    const freeHand=window.apartmentQA.fixtureContact(),cupGrip=window.apartmentQA.tumblerContact();
    expect(freeHand?.hand==='left' && freeHand.id==='bed-fan' && freeHand.changeGapMm<6 && snap().held && cupGrip.padErrorMm<1.5,'Lost independent free-hand or tumbler contact');
    passed('Left index operates fan while right hand carries tumbler',{gapMm:+freeHand.changeGapMm.toFixed(2),cupPadErrorMm:cupGrip.padErrorMm});
    await walk(5.80,3.35);await walk(4.42,3.35);
    await roundTrip('bath-door',4.42,5.55);
    await walk(3.65,6.44);await walk(3.65,7.52);await walk(3.05,8.42);await walk(3.05,8.98);
    stage='Place the cup on the kitchen counter';update();
    await interactWith('place-kitchen');
    await until(()=>!snap().held && !snap().busy,6500,'Kitchen placement failed');
    expect(Math.abs(snap().tumblerHeight-.959)<.018,'Cup missed the clear granite');
    passed(stage,{cupCenterM:metres(snap().tumblerHeight)});
    await walk(2.07,8.75);
    await roundTrip('kitchen-tap',2.07,8.75);
    await walk(3.65,8.20);await walk(3.65,6.43);await walk(4.42,5.55);await walk(5.75,5.55);
    await roundTrip('basin-tap',6.23,5.41);
    await walk(7.45,5.58);
    async function crossShowerStep(x,z,label){
      let sampling=true,splitFrames=0,deepest=0,peakBallSpeed=0,lastSample;
      const startCenter=window.apartmentQA.estimatedBodyCenter()[1];
      const observe=(async()=>{
        while(sampling){
          const feet=window.apartmentQA.soles(),time=window.apartmentQA.pose().time;
          const heights=feet.map(f=>f[1].point[1]);
          if(lastSample && time>lastSample.time){
            peakBallSpeed=Math.max(peakBallSpeed,...heights.map((h,i)=>Math.abs(h-lastSample.heights[i])/(time-lastSample.time)));
          }
          lastSample={heights,time};
          const floors=feet.map(patches=>patches.map(p=>p.floor));
          // A foot may bridge the edge at heel strike or toe-off. Compare
          // the same ball landmark on each foot, during actual contact on either.
          if(Math.abs(floors[0][1]-floors[1][1])>.06 &&
            feet.some(f=>f.some(p=>Math.abs(p.point[1]-p.floor)<.015)))splitFrames++;
          deepest=Math.max(deepest,...feet.flat().map(({point,floor})=>floor-point[1]));
          await delay(15);
        }
      })();
      try{await walk(x,z);await delay(330);}finally{sampling=false;await observe;}
      const centerDelta=window.apartmentQA.estimatedBodyCenter()[1]-startCenter;
      expect(splitFrames>0 && deepest<.009 && (label==='Ascend'?centerDelta>.04:centerDelta<-.04),
        label+' threshold: '+splitFrames+' split frames, penetration '+deepest+' m, estimated centre change '+centerDelta+' m');
      passed(label+' the 8 cm shower threshold on independent feet',{splitFrames,peakBallVerticalSpeedMps:+peakBallSpeed.toFixed(3),maxPatchPenetrationMm:+(deepest*1000).toFixed(2),estimatedBodyCenterChangeMm:Math.round(centerDelta*1000)});
    }
    await crossShowerStep(8.37,5.51,'Ascend');await roundTrip('shower',8.37,5.51);
    expect(snap().player.grounded && snap().player.y>.06,'Shower step did not support Ari');
    await crossShowerStep(7.45,5.58,'Descend');await walk(6.15,5.58);await walk(4.42,5.55);
    await walk(4.42,3.35);await walk(5.80,3.35);
    await roundTrip('bed-fan',5.50,2.45);
    await roundTrip('bedside-lamp',5.93,1.23);
    await walk(5.80,3.35);await walk(4.39,3.35);
    await walk(3.65,3.48);await walk(3.64,1.28);
    await roundTrip('television',3.94,1.28);
    await walk(3.36,.90);await roundTrip('living-fan',2.42,.69);
    await walk(3.57,1.02);await walk(3.63,3.45);await walk(start.x,start.z);
    expect(snap().room==='living' && snap().player.grounded,'Tour must return to the original room and floor');
    passed('Return to the starting position',{distanceM:metres(distance(start,snap().player))});
  }
  function onError(event) {
    if (event.target?.tagName === 'SCRIPT') failure = new Error('Script could not load: ' + event.target.src);
    else if (event.message) failure = new Error(event.message);
  }

  window.addEventListener('error', onError, true);
  update();
  try {
    const ready = await until(() => snap()?.state === 'ready' && snap(), 120000, 'Apartment startup exceeded 120 seconds. Check the game module and asset requests.');
    expect(ready.bones === 52, 'Expected 52 rig bones, got ' + ready.bones);
    expect(ready.renderCalls > 0, 'No WebGL draw calls were recorded after startup.');
    passed('Apartment renders with Ari’s rig', {bones: ready.bones, lastRenderDrawCalls: ready.renderCalls});

    stage = 'Enter and walk forward'; update();
    document.getElementById('start').click();
    expect(snap().state === 'playing', 'Enter apartment did not start gameplay.');
    const start = snap().player;
    key('KeyW', true);
    let moved;
    try {
      moved = await until(() => { const s = snap(); return s.state === 'playing' && distance(s.player, start) >= 0.25 && s; }, 15000, 'Holding W did not move Ari 0.25 m in 15 seconds.');
    } finally { key('KeyW', false); }
    passed('W moves Ari forward', {displacementM: Number(distance(moved.player, start).toFixed(3)), room: moved.room});

    stage = 'Pause and verify movement stops'; update();
    escape();
    expect(snap().state === 'paused', 'Escape did not pause the game.');
    const paused = snap().player;
    key('KeyW', true);
    try { await delay(250); } finally { key('KeyW', false); }
    const still = snap();
    expect(still.state === 'paused' && distance(still.player, paused) < 0.001, 'Ari moved during the pause.');
    passed('Paused game ignores movement');
    stage = 'Resume the apartment'; update();
    escape();
    expect(snap().state === 'playing', 'Escape did not resume gameplay.');
    passed('Escape resumes gameplay');
    if (['tumbler','apartment','posture','handling'].includes(scenario)) await apartmentRoute(start, moved.player);
    result.status = 'passed';
  } catch (error) {
    result.message = String(error?.message || error);
    const unsupported = /(?:error creating|cannot create|failed to create|unable to create).*WebGL|WebGL.*(?:not supported|is unavailable)|graphics context was interrupted|browser suspended gameplay/i;
    result.status = unsupported.test(result.message) ? 'blocked' : 'failed';
    if(!error.reported)result.checks.push({name: stage, status: result.status, message: result.message});
  } finally {
    window.removeEventListener('error', onError, true);
    if (snap()?.state === 'playing') escape();
    update();
    document.getElementById('qa-repeat').hidden = false;
    window.dispatchEvent(new CustomEvent('projectari-smoke-complete', {detail: result}));
  }
}
