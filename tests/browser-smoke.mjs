// This runner uses the same game, WebGL context and controls as the play page.
runSmokeTest();

async function runSmokeTest() {
  const status = document.getElementById('qa-status');
  const details = document.getElementById('qa-result');
  const started = performance.now();
  const result = {suite: 'apartment-smoke-v1', status: 'running', checks: []};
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
  function passed(name, measured) {
    result.checks.push({name, status: 'passed', ...measured});
    update();
  }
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
  function escape() { key('Escape', true); key('Escape', false); }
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
    result.status = 'passed';
  } catch (error) {
    result.message = String(error?.message || error);
    const unsupported = /(?:error creating|cannot create|failed to create|unable to create).*WebGL|WebGL.*(?:not supported|is unavailable)|graphics context was interrupted|browser suspended gameplay/i;
    result.status = unsupported.test(result.message) ? 'blocked' : 'failed';
    result.checks.push({name: stage, status: result.status, message: result.message});
  } finally {
    window.removeEventListener('error', onError, true);
    if (snap()?.state === 'playing') escape();
    update();
    document.getElementById('qa-repeat').hidden = false;
    window.dispatchEvent(new CustomEvent('projectari-smoke-complete', {detail: result}));
  }
}
