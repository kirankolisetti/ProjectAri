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
    const approachWrist=[];
    await until(()=>{
      if(id==='ladle' && !snap().item){
        const reach=qa.itemReach();
        if(reach?.time>.10 && reach.time<.42)approachWrist.push(Math.hypot(...qa.joints().rotations.RightHand));
      }
      return snap().item===id && ready();
    },5500,'Could not latch '+id);
    if(id==='ladle'){
      check('The approaching wrist stays aligned with the forearm before the fingers close',
        {samples:approachWrist.length,maxWristRotation:Math.max(...approachWrist)},
        approachWrist.length>2 && Math.max(...approachWrist)<50);
    }
    await delay(650);
    const hands=qa.itemContact(), widths=qa.fingerWidths().filter(f=>hands.some(h=>f.name.startsWith(h.hand==='right'?'Right':'Left')));
    const {pickupGapsMm:pickupGaps,supportBeforeLiftMs}=qa.itemReach();
    const arms=qa.heldPose().arms;
    const width=Math.min(...arms.map(a=>a.sections[0].minPct));
    const loadBearing=hands.map(h=>h.supportMm?Object.values(h.supportMm).filter(n=>n!==null&&n<4).length:null);
    const thumb=hands.map(h=>h.thumbIndexClearanceMm).filter(Number.isFinite);
    const cap=hands[0].capClearanceMm;
    const maxWidthChange=Math.max(...widths.map(f=>Math.max(1-f.min,f.max-1)*100));
    const worst=Math.max(...hands.map(h=>Math.max(h.errorMm,h.overlapMm,h.bodyOverlapMm)));
    check(id+' has the intended skin contacts and preserves finger width',{hands,arms,loadBearing,supportBeforeLiftMs,pickupGapMm:pickupGaps.map(n=>+n.toFixed(2)),maxWidthChangePct:+maxWidthChange.toFixed(2)},
      supportBeforeLiftMs>=30 && width>84 && arms.every(a=>a.angle<49) && thumb.every(n=>n>.1&&n<10) &&
      loadBearing.every(n=>n===null||n>=(id==='book'?4:3)) && (id!=='bottle'||cap>8) && hands.length===(id==='box'?2:1)&&pickupGaps.length===hands.length&&Math.max(...pickupGaps)<8&&worst<3&&maxWidthChange<6&&widths.every(f=>f.count>0));
    if(id==='ladle'||id==='remote'){
      const {upperArmTilt,elbowFlex,elbowOutMm}=qa.joints().sides[0];
      check(id+' rests with a low elbow and aligned wrist',{upperArmTilt,elbowFlex,elbowOutMm,wristBend:arms[0].angle},
        upperArmTilt<30 && elbowOutMm<90 && elbowFlex>60 && elbowFlex<115 && arms[0].angle<22);
    }
  }
  function ladlePose(){
    const joint=qa.joints(),arm=joint.sides[0];
    return {elbow:arm.elbowFlex,crease:arm.elbowPlaneError,thumbRiseMm:arm.thumbSideRiseMm,
      wristRotation:Math.hypot(...joint.rotations.RightHand)};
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
    const television=snap().actions.television;
    if(document.getElementById('drink').hidden)throw Error('Missing use prompt for '+id);
    tap('KeyF');await until(()=>snap().usingItem,1500,'No use action for '+id);
    const poses=[],stirArms=[];
    const hands=await until(()=>{
      const p=qa.heldPose();if(p)poses.push(p);
      if(id==='remote' && p?.time>.55 && p.time<.76 || id!=='remote' && p?.time>.45)return qa.itemContact();
    },2500,'Missing use pose for '+id);
    await until(()=>{
      const p=qa.heldPose();
      if(p)poses.push(p);
      if(id==='ladle' && p?.time>=.69 && p.time<=1.51)stirArms.push(ladlePose());
      return !snap().usingItem;
    },3800,'Use did not recover for '+id);
    check(id+' use retains the grip',{hands},snap().item===id&&hands.every(h=>h.errorMm<4&&h.overlapMm<4&&(id!=='remote'||h.buttonGapMm<2.5)));
    if(id==='remote'){
      const atKey=poses.filter(p=>p.time>=.55&&p.time<=.76);
      const aim=Math.max(...atKey.map(p=>p.aimDeg)),face=Math.min(...atKey.map(p=>p.faceUp));
      const wrist=Math.max(...atKey.map(p=>p.arms[0].angle));
      check('Remote exposes the button face and points at the screen during the press',{aimDeg:+aim.toFixed(2),faceUp:+face.toFixed(3),wrist},
        atKey.length>0&&aim<7&&face>.80&&wrist<30&&snap().actions.television!==television);
    }
    if(id==='ladle'){
      const stir=poses.filter(p=>p.time>=.69&&p.time<=1.51),offsets=stir.map(p=>p.bowl);
      check('Thumb stays above the little finger and elbow crease follows the stir', {samples:stirArms.length,
        minThumbRiseMm:Math.min(...stirArms.map(a=>a.thumbRiseMm)),maxCreaseError:Math.max(...stirArms.map(a=>a.crease)),
        maxWristRotation:Math.max(...stirArms.map(a=>a.wristRotation))},
        stirArms.length>4 && stirArms.every(a=>a.thumbRiseMm>30 && a.crease<10 && a.wristRotation<35));
      const radii=offsets.map(([x,,z])=>Math.hypot(x,z));
      const quadrants=new Set(offsets.map(([x,,z])=>(x>=0?2:0)+(z>=0?1:0)));
      const gap=.116-.041-Math.max(...radii);
      const wrist=Math.max(...stir.map(p=>p.arms[0].angle));
      check('Ladle enters the saucepan and stirs all four quadrants clear of the wall',{samples:stir.length,quadrants:quadrants.size,
        wallClearanceMm:+(1000*gap).toFixed(1),maxWristBendDeg:wrist,depthMm:offsets.map(([,y])=>Math.round(-1000*y))},
        quadrants.size===4&&gap>.010&&wrist<35&&radii.every(n=>n>.015)&&offsets.every(([,y])=>y<-.020&&y>-.082));
    }
  }
  const initial=snap().items;
  await visit('remote',[[3.05,2.24],[2.55,2.24]]);
  const television=snap().actions.television;await use('remote');
  check('Remote button changes the actual television',{on:snap().actions.television},television!==snap().actions.television);
  for(const [x,z] of [[2.65,3.49],[1.45,3.53],[1.36,3.21]])await walk(x,z);
  await interactWith('sofa');await until(()=>snap().seatAmount===1,4500,'Could not sit with the remote');
  await delay(850);
  const atRest=qa.joints().sides;
  await use('remote');await delay(400);
  const afterPress=qa.joints().sides;
  check('Seated remote returns to the lap with both elbows bent',
    {atRest,afterPress},snap().item==='remote'&&snap().seat==='sofa'&&[...atRest,...afterPress].every(a=>
      a.elbowFlex>55 && a.elbowFlex<110 && a.upperArmTilt<26));
  tap('KeyE');await until(()=>!snap().seat&&ready(),4000,'Could not stand with the remote');
  for(const [x,z] of [[1.45,3.53],[2.65,3.49],[2.51,2.75]])await walk(x,z);
  await release('remote');
  await visit('remote',[[2.55,2.76]]);
  await release('remote');
  await visit('book',[[3.57,2.21],[4.03,2.03]]);await use('book');await release('book');
  await visit('box',[[4.04,3.35],[5.84,3.35],[7.72,3.02]]);
  key('ShiftLeft',true);key('KeyD',true);await delay(420);key('KeyD',false);key('ShiftLeft',false);
  const heavySpeed=snap().player.speed;await delay(220);
  check('Packed box loads both hands and limits running',{speedMps:+heavySpeed.toFixed(2)},heavySpeed>.25&&heavySpeed<1.18&&qa.itemContact().length===2);
  await walk(7.43,3.35);await walk(5.76,3.35);await walk(4.45,3.35);
  const through=qa.itemContact();
  check('Both box handles stay under load through the bedroom door',{hands:through},through.length===2&&through.every(h=>h.errorMm<4));
  await walk(3.24,4.05);await walk(1.35,4.38);
  await release('box');
  const placed=qa.setDownGaps('box');
  check('Both hands retain the box until its carton reaches the table',{setDownGapsMm:placed},placed?.length===2&&Math.max(...placed)<8);
  await walk(3.16,4.00);await walk(4.45,3.35);await walk(5.85,3.35);
  await visit('case',[[8.25,3.28],[8.37,2.56],[8.65,1.72]]);await release('case');
  await visit('bucket',[[8.50,2.69],[7.74,3.22],[5.85,3.35],[4.48,3.35],[4.46,5.55],[5.80,5.55],[7.78,5.58],[8.81,5.65]]);
  await walk(8.36,5.96);await walk(7.64,6.04);await walk(6.39,6.04);await walk(6.20,5.63);await walk(5.65,5.55);await walk(4.64,5.55);
  const low=qa.heldPose().arms[0];
  check('Bucket clears the bathroom doorway beside the body',{angle:low.angle,forwardMm:low.forwardMm},low.angle<45&&low.forwardMm>-80);
  // Step fully out, turn in the living room, then return along the centre of the opening.
  await walk(4.09,5.53);await walk(4.30,5.49);await walk(5.94,5.49);await walk(7.64,5.55);await walk(8.4,5.62);await release('bucket');
  await visit('bottle',[[7.90,5.72],[5.78,5.55],[4.47,5.55],[3.66,6.44],[3.66,7.33],[3.97,7.35]]);
  await use('bottle');await release('bottle');
  await visit('ladle',[[3.58,8.95],[1.16,8.99]]);await use('ladle');
  await walk(2.12,8.70);tap('KeyF');await delay(180);
  const carry=ladlePose();
  check('Open-space ladle carry has an open elbow, thumb-up grip and aligned wrist',carry,
    carry.elbow>48 && carry.elbow<80 && carry.crease<9 && carry.thumbRiseMm>32 && carry.wristRotation<24);
  check('Ladle stays in hand and the stir prompt clears beyond the saucepan',{},
    snap().item==='ladle'&&!snap().usingItem&&document.getElementById('drink').hidden);
  await release('ladle');
  tap('Escape');await delay(100);document.getElementById('reset').click();await delay(650);
  const after=snap(), drift=Object.entries(initial).map(([id,position])=>Math.hypot(...after.items[id].map((v,i)=>v-position[i])));
  check('Restart restores all loose items and releases both hands',{restoredObjects:drift.length,maxDriftMm:+(1000*Math.max(...drift)).toFixed(1)},
    !after.item&&!after.held&&drift.length===7&&Math.max(...drift)<.035);
  // Transport the case in its own clear lane after the reset. Dropping a
  // rigid case at a later navigation waypoint deliberately obstructs it.
  stage('Carry the closed case across the bedroom');
  for(const [x,z] of [[4.42,3.35],[5.85,3.35],[6.65,4.02],[8.45,4.02],[8.52,3.28],[8.37,2.56],[8.65,1.72]])await walk(x,z);
  await interactWith('case');await until(()=>snap().item==='case'&&ready(),5000,'Case did not latch');
  await delay(750);
  const caseStart=snap().items.case,person=snap().player;
  key('KeyS',true);
  try{await until(()=>Math.hypot(snap().player.x-person.x,snap().player.z-person.z)>.30,3500,'Could not carry case away from pickup');}
  finally{key('KeyS',false);}
  const caseTravel=Math.hypot(...snap().items.case.map((value,i)=>value-caseStart[i]));
  const caseHand=qa.itemContact()[0];
  check('Closed case travels beside Ari with the handle gripped',
    {travelCm:+(caseTravel*100).toFixed(1),padErrorMm:caseHand?.errorMm},
    snap().item==='case' && caseTravel>.20 && caseHand?.errorMm<4);
  if(failures.length)throw Error(failures.join(', '));
}
