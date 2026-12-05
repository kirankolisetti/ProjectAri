import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../',import.meta.url));
function run(script, args=[], env={}) {
  const result = spawnSync(process.execPath,[script,...args],{
    cwd:root, env:{...process.env,...env}, stdio:'inherit'
  });
  if(result.error) throw result.error;
  if(result.status!==0) process.exit(result.status??1);
}

run('tests/physics.mjs');
run('tests/walking-continuity.mjs');
run('tests/apartment.mjs');
run('character/verify.cjs');
run('tests/eyes.mjs');
run('tests/ears.mjs');
run('tests/hand-coordination.mjs');
run('tests/biomechanics.mjs');
run('tests/forward-walk.mjs');
run('tests/action-joints.mjs');
for(const hz of ['30','60','120']) {
  run('tests/input.mjs',[],{DOOR_TEST_HZ:hz});
  run('tests/tour.mjs',['apartment',hz]);
  run('tests/tour.mjs',['posture',hz]);
  run('tests/tour.mjs',['handling',hz]);
}
for(const hz of ['30','60','120','variable']){
  for(const path of ['hero','ladle'])run('tests/endurance-local.mjs',['-',path],{ENDURANCE_HZ:hz});
  run('tests/endurance-feedback.mjs',[hz]);
}
run('tests/tour.mjs',['handling','variable']);
run('tests/tour.mjs',['apartment','variable']);
for(const scenario of ['smoke','tumbler','webgl','missing-rig','lost-loading','lost-compiling']){
  run('tests/tour.mjs',[scenario]);
}
console.log('All local apartment suites passed, including four expected startup failures.');
