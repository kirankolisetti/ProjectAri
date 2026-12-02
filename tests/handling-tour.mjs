// Real keyboard input throughout; the QA surface only reads the scene.
export async function runHandlingTour({walk,interactWith,tap,key,until,delay,snap,record,stage}){
  const qa=window.apartmentQA;
  const failures=[];
  function check(name,details,pass){record(name,details,pass);if(!pass)failures.push(name);}
  const ready=()=>!snap().busy&&!snap().usingItem;
  async function visit(id,route){
    stage('Pick up '+id);
    for(const [x,z] of route)await walk(x,z);
    for(let i=0;snap().action!==id&&i<8;i++){tap('KeyQ');await delay(60);}
    await interactWith(id);
    await until(()=>snap().item===id&&ready(),5500,'Could not latch '+id);
    await delay(650);
    const hands=qa.itemContact(), widths=qa.fingerWidths().filter(f=>hands.some(h=>f.name.startsWith(h.hand==='right'?'Right':'Left')));
    const pickupGaps=qa.itemReach().pickupGapsMm;
    const maxWidthChange=Math.max(...widths.map(f=>Math.max(1-f.min,f.max-1)*100));
    const worst=Math.max(...hands.map(h=>Math.max(h.errorMm,h.overlapMm,h.bodyOverlapMm)));
    check(id+' has the intended skin contacts and preserves finger width',{hands,pickupGapMm:pickupGaps.map(n=>+n.toFixed(2)),maxWidthChangePct:+maxWidthChange.toFixed(2)},
      hands.length===(id==='box'?2:1)&&pickupGaps.length===hands.length&&Math.max(...pickupGaps)<8&&worst<3&&maxWidthChange<6&&widths.every(f=>f.count>0));
  }
  async function release(id){
    const action=snap().action;
    if(!action?.startsWith('release-')&&!action?.startsWith('put-'))throw Error('No release available for '+id+' at '+JSON.stringify(snap().player));
    await interactWith(action);
    await until(()=>!snap().item&&ready(),4500,'Failed to release '+id);await delay(550);
    // The pail can roll after a rim landing. Give it room to right itself or rest on its side.
    if(id==='bucket')await walk(8.34,5.76);
    let rest;
    try { rest=await until(()=>{
      const r=qa.itemSupport(id);return ((r.supported&&r.speed<.09)||r.asleep)&&r;
    },6500,id+' did not settle on a physical support'); }
    catch(error){throw new Error(error.message+' Last rigid body '+JSON.stringify(qa.itemSupport(id)));}
    check(id+' releases to a finite physical support',{heightM:+rest.height.toFixed(3),speedMps:+rest.speed.toFixed(3),supported:rest.supported,asleep:rest.asleep},
      rest.position.every(Number.isFinite)&&rest.height>-.005&&(rest.supported||rest.asleep));
  }
  async function use(id){
    tap('KeyF');await until(()=>snap().usingItem,1500,'No use action for '+id);
    await delay(485);
    const hands=qa.itemContact();
    await until(()=>!snap().usingItem,2700,'Use did not recover for '+id);
    check(id+' use retains the grip',{hands},snap().item===id&&hands.every(h=>h.errorMm<4&&h.overlapMm<4&&(id!=='remote'||h.buttonGapMm<2.5)));
  }
  const initial=snap().items;
  await visit('remote',[[3.05,2.24],[2.55,2.24]]);
  const television=snap().actions.television;await use('remote');
  check('Remote button changes the actual television',{on:snap().actions.television},television!==snap().actions.television);
  await walk(2.51,2.75);await release('remote');
  await visit('remote',[[2.55,2.76]]);
  await release('remote');
  await visit('book',[[3.57,2.21],[4.03,2.03]]);await use('book');await release('book');
  await visit('box',[[4.04,3.35],[5.84,3.35],[7.72,3.02]]);
  key('ShiftLeft',true);key('KeyD',true);await delay(420);key('KeyD',false);key('ShiftLeft',false);
  const heavySpeed=snap().player.speed;await delay(220);
  check('Packed box loads both hands and limits running',{speedMps:+heavySpeed.toFixed(2)},heavySpeed>.25&&heavySpeed<1.18&&qa.itemContact().length===2);
  await walk(7.38,3.54);await release('box');
  await visit('case',[[8.25,3.28],[8.37,2.56],[8.65,1.72]]);await release('case');
  await visit('bucket',[[8.50,2.69],[7.74,3.22],[5.85,3.35],[4.48,3.35],[4.46,5.55],[5.80,5.55],[7.78,5.58],[8.81,5.65]]);
  await release('bucket');
  await visit('bottle',[[7.90,5.72],[5.78,5.55],[4.47,5.55],[3.66,6.44],[3.66,7.33],[3.97,7.35]]);
  await use('bottle');await release('bottle');
  await visit('ladle',[[3.58,8.95],[1.16,8.99]]);await use('ladle');await release('ladle');
  tap('Escape');await delay(100);document.getElementById('reset').click();await delay(650);
  const after=snap(), drift=Object.entries(initial).map(([id,position])=>Math.hypot(...after.items[id].map((v,i)=>v-position[i])));
  check('Restart restores all loose items and releases both hands',{restoredObjects:drift.length,maxDriftMm:+(1000*Math.max(...drift)).toFixed(1)},
    !after.item&&!after.held&&drift.length===7&&Math.max(...drift)<.035);
  if(failures.length)throw Error(failures.join(', '));
}
