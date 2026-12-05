// Read the rendered skeleton while the tour drives the ordinary apartment controls.
const radiansToDegrees = 180 / Math.PI;
const round = n => Number(n.toFixed(2));
const mean = values => values.reduce((a,b) => a+b, 0) / values.length;
const horizontal = (a,b) => Math.hypot(a[0]-b[0],a[2]-b[2]);
const distance = (a,b) => Math.hypot(...a.map((n,i) => n-b[i]));
const yawGap = (a,b) => Math.abs(Math.atan2(Math.sin(a-b),Math.cos(a-b))) * radiansToDegrees;

function trunkPitch(p) {
  const [x,y,z] = p.neck.map((n,i) => n-p.hips[i]);
  return Math.atan2(x*Math.sin(p.yaw)+z*Math.cos(p.yaw),y) * radiansToDegrees;
}
function thighGap(p) {
  const thigh=p.leftThigh, knee=p.leftKnee, palm=p.palms[1];
  const axis=knee.map((n,i)=>n-thigh[i]), offset=palm.map((n,i)=>n-thigh[i]);
  const fraction=Math.max(0,Math.min(1,axis.reduce((sum,n,i)=>sum+n*offset[i],0)/axis.reduce((sum,n)=>sum+n*n,0)));
  return distance(palm,thigh.map((n,i)=>n+fraction*axis[i]));
}
function seatMeasures(frames, id) {
  const active=frames.filter(p=>p.seat===id);
  const first=active.findIndex(p=>p.seatAmount>0), last=active.findIndex(p=>p.seatAmount===1);
  if(first<0 || last<=first) throw Error('Missing descent or settled frame for '+id);
  const lastLoaded=active.findLastIndex(p=>p.seatAmount>0);
  const transfer=active.slice(Math.max(0,first-1),lastLoaded+2);
  const ref=transfer[0], rest=active[last];
  const drift=Math.max(...transfer.flatMap(p=>p.feet.map((foot,i)=>horizontal(foot,ref.feet[i]))));
  const approach=active.findLastIndex((p,i)=>i<first && p.seatFootwork===0);
  if(approach<0)throw Error('Missing initial footprints for '+id);
  const entry=active[approach],steps=active.filter(p=>p.seatFootwork>0 && p.seatFootwork<1);
  // Only the swing foot travels. Test the other heel against its original or
  // final footprint until both feet are back on the floor after the rise.
  const supportDrift=Math.max(...steps.map(p=>p.seatFootwork<.5 ?
    distance(p.feet[1],entry.feet[1]):distance(p.feet[0],rest.feet[0])));
  const returnDrift=Math.max(...frames.at(-1).feet.map((f,i)=>horizontal(f,entry.feet[i])));
  const transition=transfer.filter(p=>p.seatAmount>.08 && p.seatAmount<.92);
  const lean=Math.max(...transition.map(trunkPitch))-trunkPitch(ref);
  return {turnRemainingAtDescentDeg:round(yawGap(active[first].yaw,rest.yaw)), peakFootExcursionCm:round(drift*100),
    supportDriftCm:round(supportDrift*100),returnDriftCm:round(returnDrift*100),
    forwardHingeDeg:round(lean), seatedHipHeightCm:round(rest.hips[1]*100)};
}

// Recording is opt-in. The generated videos contain the game canvas only.
function startClip(name) {
  if(new URLSearchParams(location.search).get('record')!=='1') return;
  const canvas=document.getElementById('view');
  const mime=['video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm'].find(m=>window.MediaRecorder?.isTypeSupported(m));
  if(!mime || !canvas.captureStream) return;
  const stream=canvas.captureStream(30), chunks=[];
  const recorder=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:2800000});
  recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
  recorder.onstop=()=>{
    stream.getTracks().forEach(track=>track.stop());
    const link=document.createElement('a');
    link.href=URL.createObjectURL(new Blob(chunks,{type:'video/webm'}));
    link.download='ari-'+name+'.webm';link.textContent='Save '+name+' clip';link.style.color='#b3f7c1';
    const box=document.getElementById('qa-panel');box.append(document.createElement('br'),link);
  };
  recorder.start();
  return ()=>recorder.stop();
}

export async function runPostureTour({walk,interactWith,tap,key,until,delay,snap,record,stage}) {
  const pose=()=>window.apartmentQA.pose();
  const failures=[];
  function assess(name, values, pass) {
    record(name,values,pass);
    if(!pass)failures.push(name);
  }
  async function observe(label,clip,action,sample=pose) {
    stage(label);
    const frames=[], stop=clip && startClip(clip);
    let active=true;
    const collect=(async()=>{
      while(active) {
        const p=sample();
        if(!frames.length || frames.at(-1).time!==p.time)frames.push(p);
        await delay(12);
      }
    })();
    try { await action(); }
    finally {
      active=false;
      await collect;
      // The encoder can trail the WebGL compositor by several frames on a
      // loaded GPU. Keep the settled pose visible through its last keyframe.
      if(stop){await delay(750);stop();}
    }
    return frames;
  }
  const idle=()=>!snap().busy;
  tap('KeyC');
  const sideFrames=await observe('Sidestep in first person','',async()=>{
    for(const [code,ms] of [['KeyA',540],['KeyD',920],['KeyA',350]]){
      key(code,true);try{await delay(ms);}finally{key(code,false);}
    }
    await delay(230);
  },()=>{const p=pose(),j=window.apartmentQA.joints();return {...p,width:j.points.LeftFoot[0]-j.points.RightFoot[0]};});
  const movingSide=sideFrames.filter(p=>p.speed>.42);
  const narrowest=movingSide.length?Math.min(...movingSide.map(p=>p.width)):0;
  assess('First-person lateral steps keep the ankles in order',
    {movingFrames:movingSide.length,minAnkleSeparationCm:round(narrowest*100)},
    movingSide.length>4 && narrowest>.09);
  tap('KeyC');await walk(3.30,3.45);
  const jogFrames=await observe('Jog along the hall','',async()=>{
    key('ShiftLeft',true);
    try {await walk(3.30,6.45);} finally {key('ShiftLeft',false);}
  },()=>({...pose(),sides:window.apartmentQA.joints().sides}));
  const fast=jogFrames.filter(p=>p.speed>2.3);
  const airborne=fast.filter(p=>p.sides.every(s=>Math.min(s.heelMm,s.ballMm,s.toeMm)>5));
  const peakKnee=fast.reduce((peak,p)=>Math.max(peak,...p.sides.map(s=>s.kneeFlex)),0);
  assess('Jog clears both bare feet and folds the swing knee',
    {fastFrames:fast.length,airborneFrames:airborne.length,peakKneeFlexDeg:round(peakKnee)},
    airborne.length>0 && peakKnee>74 && peakKnee<125);
  await walk(3.30,3.45);
  const walkFrames=await observe('Walk down the hall and brake','walk',async()=>{
    await walk(3.30,6.45);await delay(250);
  });
  const stride=walkFrames.filter(p=>p.speed>1.14);
  const band=(lo,hi)=>stride.filter(p=>p.phase%0.5>=lo && p.phase%0.5<hi);
  const middle=band(.19,.31), contact=stride.filter(p=>p.phase%0.5<.07 || p.phase%0.5>.46);
  const rise=100*(mean(middle.map(p=>p.hips[1]))-mean(contact.map(p=>p.hips[1])));
  const shift=100*mean(middle.map(p=>{
    const rightward=(p.hips[0]-p.root[0])*Math.cos(p.yaw)-(p.hips[2]-p.root[2])*Math.sin(p.yaw);
    return rightward*(p.phase<.5?-1:1);
  }));
  assess('Walk transfers weight over the supporting foot and brakes',{midstanceRiseCm:round(rise),shiftTowardSupportCm:round(shift),midstanceSamples:middle.length,contactSamples:contact.length},
    middle.length>=4 && contact.length>=4 && rise>.8 && shift>.8 && pose().speed<.1);
  const cadences=[];
  for(let i=1;i<walkFrames.length;i++){
    const a=walkFrames[i-1],b=walkFrames[i];
    if(a.speed>1.30 && b.speed>1.30 && b.time>a.time)
      cadences.push(120*((b.phase-a.phase+1)%1)/(b.time-a.time));
  }
  const cadence=mean(cadences);
  assess('Indoor walk has a measured two-step cadence',{stepsPerMinute:round(cadence),samples:cadences.length},
    cadences.length>=4 && cadence>100 && cadence<136);

  await walk(1.66,6.44);await interactWith('tumbler');await until(()=>snap().held&&idle(),4500,'Dining pickup failed');
  await walk(2.95,6.41);
  const carryFrames=await observe('Carry the tumbler through the kitchen doorway','carry',async()=>{
    await walk(3.65,6.44);await walk(3.65,7.52);await delay(240);
  });
  const carryOffsets=carryFrames.map(p=>distance(p.palms[0],p.cup)*100);
  const carryGap=Math.max(...carryOffsets);
  assess('Carry through a doorway with the right hand', {peakPalmToCupCenterCm:round(carryGap)},
    carryFrames.every(p=>p.held) && Math.min(...carryOffsets)>5.1 && carryGap<6.3 && snap().room==='kitchen');
  await walk(2.32,7.80);
  await interactWith('release');await until(()=>!snap().held&&snap().tumblerHeight<.08,3000,'Cup did not fall');await delay(550);
  const ready=pose();
  const cancelled=await observe('Interrupt a floor reach with a movement key',null,async()=>{
    await interactWith('tumbler');
    await until(()=>ready.hips[1]-pose().hips[1]>.13&&!snap().held,3500,'Could not interrupt the bend before pickup');
    key('KeyD',true);
    try { await delay(80); } finally { key('KeyD',false); }
    await delay(650);
  });
  let peakVelocity=0;
  for(let i=1;i<cancelled.length;i++){
    const before=cancelled[i-1],after=cancelled[i];
    peakVelocity=Math.max(peakVelocity,(after.hips[1]-before.hips[1])/(after.time-before.time));
  }
  assess('A cancelled floor reach recovers continuously',{peakUpwardPelvisMps:round(peakVelocity),cupStillOnFloor:!snap().held},peakVelocity<2.4&&!snap().held);

  const bending=await observe('Bend, grasp the floor tumbler and recover','bend',async()=>{
    await interactWith('tumbler');
    await until(()=>snap().held&&idle(),5000,'Floor grasp did not complete');await delay(550);
  });
  const latchIndex=bending.findIndex(p=>p.held);
  if(latchIndex<0)throw Error('Missing floor pickup frame');
  const contactFrame=bending[latchIndex];
  const {palmCm:palmGap,socketMm,closure,supportBeforeLiftMs}=contactFrame.cupContact;
  const braceGap=thighGap(contactFrame)*100, lowering=100*(ready.hips[1]-Math.min(...bending.map(p=>p.hips[1])));
  assess('Floor pickup lowers the hips, braces the free hand and reaches the cup',
    {pelvisDropCm:round(lowering),palmToCupCenterCm:round(palmGap),socketToCupAtContactMm:round(socketMm),closure:round(closure),supportBeforeLiftMs,freePalmToThighAxisCm:round(braceGap)},
    lowering>38 && Math.abs(palmGap-5.72)<1 && socketMm<10 && supportBeforeLiftMs>=30 && closure>.99 && braceGap<10);

  async function seat(id) {
    let cue, dent, untouched, knees;
    const frames=await observe('Sit, settle and stand at the '+id,id,async()=>{
      await interactWith(id);
      await until(()=>snap().seat===id && snap().seatAmount===1,4500,'Did not reach '+id);
      await delay(460);
      dent=window.apartmentQA.surfaceTravel(id);
      knees=window.apartmentQA.joints().sides.map(s=>s.kneeFlex);
      untouched=window.apartmentQA.surfaceTravel(id==='bed'?'sofa':'bed');
      await delay(80);cue=pose();tap('KeyE');await until(()=>!snap().seat && idle(),4500,'Did not rise from '+id);
      await delay(360);
    });
    const remaining=window.apartmentQA.surfaceTravel(id), pitch=trunkPitch(cue);
    assess(id+' takes local weight, supports the torso and rebounds',
      {torsoPitchDeg:round(pitch),topDentMm:round(1000*dent.top),backDentMm:round(1000*dent.back),afterRiseMm:round(1000*remaining.top),otherSeatMm:round(1000*untouched.top)},
      dent.top>(id==='sofa'?.048:.03) && dent.top<.075 && remaining.top<.003 && untouched.top<.001 &&
      (id==='sofa'?(pitch < -12 && pitch > -30 && dent.back>.016):(Math.abs(pitch)<7 && dent.back===0)));
    const m=seatMeasures(frames,id);
    assess('Align, step into stance and keep both feet planted on the '+id+' transfer',{...m,knees},
      m.turnRemainingAtDescentDeg<6 && m.peakFootExcursionCm<3 && m.supportDriftCm<2 && m.returnDriftCm<3 &&
      knees.every(k=>k>55 && k<115) && m.forwardHingeDeg>10 && snap().held);
    const firstLift=frames.find(p=>p.time>cue.time && p.seatAmount<1);
    const timing=firstLift?.riseMeasurement;
    const lean=timing?.samples?timing.maxPitch-trunkPitch(cue):0;
    const verticalDrift=timing?.samples?Math.max(Math.abs(timing.minHipY-cue.hips[1]),Math.abs(timing.maxHipY-cue.hips[1])):Infinity;
    const lead=timing?.lift!=null?timing.lift-timing.start:0;
    assess('Lean forward before lifting off the '+id,{preLiftLeanDeg:round(lean),supportedFrames:timing?.samples??0,leadSeconds:round(lead),hipDriftMm:round(verticalDrift*1000)},
      lean>9 && lead>=.20 && lead<.47 && verticalDrift<.006);
  }
  await walk(3.65,7.70);await walk(3.65,6.44);await walk(3.50,3.52);await walk(1.45,3.53);await walk(1.36,3.21);await seat('sofa');
  await interactWith('sofa');
  await until(()=>snap().seat==='sofa' && snap().seatAmount>.21 && snap().seatAmount<.8,5000,'Did not enter the sofa transfer');
  const atReverse=pose();tap('KeyE');
  await until(()=>!snap().seat && idle(),4000,'Could not reverse the sit');
  const recovered=pose();
  assess('Reverse a partial sit and retain the held cup',{reversedAt:round(atReverse.seatAmount),riseCm:round(100*(recovered.hips[1]-atReverse.hips[1]))},
    recovered.held && recovered.hips[1]>atReverse.hips[1]+.02);
  await walk(1.46,3.53);await walk(3.50,3.52);await walk(4.42,3.35);await walk(5.80,3.35);await walk(5.90,1.92);await seat('bed');
  await interactWith('bed');await until(()=>snap().seatAmount===1,5000,'Could not sit for the eye-height check');
  tap('KeyC');await delay(120);
  const eyeAtRest=snap().camera[1], seatedPose=pose();
  tap('KeyE');await until(()=>!snap().seat && idle(),4000,'Could not stand in first person');await delay(250);
  const standingPose=pose(), standingEye=snap().camera[1];
  const eyeRise=standingEye-eyeAtRest, neckRise=standingPose.neck[1]-seatedPose.neck[1];
  // The rise off a fixed-height bed depends on Ari's stature. Compare the
  // camera with independently skinned eye, neck and pelvis landmarks.
  const hipRise=standingPose.hips[1]-seatedPose.hips[1];
  const eyeError=Math.max(Math.abs(eyeAtRest-seatedPose.eyes[1]),Math.abs(standingEye-standingPose.eyes[1]));
  assess('First-person eye height follows the body on standing',
    {eyeRiseCm:round(100*eyeRise),neckRiseCm:round(100*neckRise),hipRiseCm:round(100*hipRise),cameraToFittedEyeHeightMm:round(1000*eyeError)},
    hipRise>.12 && Math.abs(eyeRise-hipRise)<.025 && Math.abs(eyeRise-neckRise)<.035 && eyeError<.001);
  tap('KeyC');
  stage('Observe a complete idle blink after standing');
  const start=pose().time;
  const cycle=await until(()=>{
    const b=window.apartmentQA.blinkCycle();
    return b.closed>start&&b.reopened>b.closed&&b;
  },10000,'No complete blink was rendered after standing');
  assess('Eyelids close and reopen after a camera and posture change',
    {peakClosure:round(cycle.peak),reopenSeconds:round(cycle.reopened-cycle.closed)},
    cycle.peak>.93 && cycle.reopened-cycle.closed<.5 && snap().held);
  if(failures.length) {
    const error=Error(failures.join(' / '));
    error.reported=true;
    throw error;
  }
}
