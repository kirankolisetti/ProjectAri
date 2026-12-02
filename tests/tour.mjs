// Exercise the same QA page route locally using a simulated display and frame clock.
import assert from 'node:assert/strict';
import { bootLocalGame, element, ticks } from './local-game.mjs';

const scenario = process.argv[2] || 'apartment';
const hz = Number(process.argv[3] || 60);
assert.ok([30,60,120].includes(hz));
const expected = new Map([
  ['smoke','passed'], ['tumbler','passed'], ['handling','passed'], ['apartment','passed'], ['posture','passed'],
  ['webgl','blocked'], ['missing-rig','failed'], ['lost-loading','blocked'], ['lost-compiling','blocked']
]);
assert.ok(expected.has(scenario), 'Unknown test scenario');
const fault = expected.get(scenario) === 'passed' ? '' : scenario;
await bootLocalGame(fault);
globalThis.location.search = '?qa=1&scenario='+scenario;
globalThis.KeyboardEvent = class extends Event {
  constructor(type, init) { super(type,init); this.key=init.key; this.code=init.code; }
};

// Resolve just the runner's polling delays from the same clock as the game.
const pending = [];
const systemTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms) => pending.push({fn, due:performance.now()+ms});
try {
  await import('./browser-smoke.mjs');
  for(let frame=0; frame<hz*360 && window.projectAriSmoke.status==='running'; frame++){
    ticks(1,hz);
    for(let i=pending.length-1;i>=0;i--) {
      if(pending[i].due<=performance.now()) pending.splice(i,1)[0].fn();
    }
    await new Promise(setImmediate);
  }
} finally {
  globalThis.setTimeout = systemTimeout;
}
const report = JSON.parse(element('qa-result').textContent);
assert.equal(report.status,expected.get(scenario),JSON.stringify(report,null,2));
assert.equal(document.documentElement.dataset.qaStatus,report.status);
if(fault){
  assert.equal(element('start').disabled,true);
  assert.equal(window.apartmentQA,undefined);
  if(fault.startsWith('lost-')) assert.match(report.message,/graphics context was interrupted/i);
  if(fault==='missing-rig') assert.match(report.message,/missing-test.glb/);
} else {
  const count = {handling:27, apartment:22, tumbler:9, smoke:4, posture:18};
  assert.equal(report.checks.length,count[scenario]);
}
console.log(JSON.stringify(report));
