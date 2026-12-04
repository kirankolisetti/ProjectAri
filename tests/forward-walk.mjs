import assert from 'node:assert/strict';
import {T, bootLocalGame} from './local-game.mjs';

await bootLocalGame();
const {createAri} = await import('../character/ari.js');
const speeds = [[1.34112,110,118], [1.43,113,122], [1.56464,117,126]];
const sides = ['Right','Left'];
const toeTips = [13488,14784]; // Distal plantar skin at the end of the forefoot roll.
const point = new T.Vector3();

for (const rate of [30,60,120,'variable']) {
  for (const [speed, minCadence, maxCadence] of speeds) {
    const actor = await createAri();
    const skin = actor.root.getObjectByName('Skin');
    const steps = rate==='variable' ? [1/28,1/60,1/35,1/112,1/45,1/78] : [1/rate];
    const samples = [[],[]];
    let elapsed=0, cycles=0, measuredTime=0;
    for (let frame=0; elapsed<5; frame++) {
      const dt=steps[frame%steps.length], previous=actor.state.phase;
      actor.root.position.z+=speed*dt;
      actor.update(dt,{speed,directionalSteps:true,floorAt:()=>0});
      elapsed+=dt;
      if (elapsed<1) continue;
      cycles+=(actor.state.phase-previous+1)%1;
      measuredTime+=dt;
      const pose=actor.measureJoints();
      for (const [i,side] of sides.entries()) {
        const wrist=pose.points[side+'Hand'], joints=pose.sides[i];
        skin.getVertexPosition(toeTips[i],point).applyMatrix4(skin.matrixWorld);
        samples[i].push({phase:(actor.state.phase+.5*i)%1, knee:joints.kneeFlex,
          elbow:joints.elbowFlex, wristX:wrist[0], wristZ:wrist[2], toeY:point.y, toeZ:point.z});
      }
    }

    const context=speed+' m/s, '+rate+' Hz';
    const cadence=120*cycles/measuredTime;
    assert.ok(cadence>minCadence && cadence<maxCadence,'Walking cadence at '+context);
    for (const leg of samples) {
      const toeOff=[], kneeInSwing=[], elbow=[], wristX=[], forward=[], backward=[];
      let toeTravel=0, plantedToe=null, preSwingKnee;
      for (const [i,s] of leg.entries()) {
        if (s.phase>=.57 && s.phase<=.60) {
          plantedToe??=s.toeZ;
          toeTravel=Math.max(toeTravel,Math.abs(s.toeZ-plantedToe));
          assert.ok(s.toeY>=-.001 && s.toeY<.003,'Trailing toes lost the tile at '+context);
        } else plantedToe=null;
        const previous=leg[i-1];
        if (previous && previous.phase<.55 && s.phase>=.55) {
          const t=(.55-previous.phase)/(s.phase-previous.phase);
          preSwingKnee=T.MathUtils.lerp(previous.knee,s.knee,t);
        }
        if (previous && previous.phase<.60 && s.phase>=.60 && preSwingKnee!==undefined) {
          const t=(.60-previous.phase)/(s.phase-previous.phase);
          const angle=T.MathUtils.lerp(previous.knee,s.knee,t);
          assert.ok(angle>preSwingKnee+5,'Trailing knee should flex before toe-off at '+context);
          toeOff.push(angle);
          preSwingKnee=undefined;
        }
        if (s.phase>=.72 && s.phase<=.86) kneeInSwing.push(s.knee);
        if (s.phase<.05) backward.push(s.wristZ);
        if (s.phase>=.5 && s.phase<.55) forward.push(s.wristZ);
        elbow.push(s.elbow); wristX.push(s.wristX);
      }
      assert.ok(toeOff.length>=3 && Math.min(...toeOff)>32 && Math.max(...toeOff)<48,'Toe-off knee angle at '+context);
      assert.ok(toeTravel<.002,'Planted toe slid during push-off at '+context);
      assert.ok(Math.max(...kneeInSwing)>55 && Math.max(...kneeInSwing)<69,'Swing knee angle at '+context);
      assert.ok(Math.min(...elbow)>10 && Math.max(...elbow)<45 && Math.max(...elbow)-Math.min(...elbow)>10,'Free elbow swing at '+context);
      const sideways=Math.max(...wristX)-Math.min(...wristX);
      assert.ok(sideways>.012 && sideways<.050,'Free wrist lateral travel at '+context);
      assert.ok(Math.min(...forward)-Math.max(...backward)>.17,'Arm must swing opposite its own leg at '+context);
    }
    console.log('PASS forward walk at '+context+', '+cadence.toFixed(1)+' steps/min');
  }
}

// Accelerate sideways into a sharp change of heading while the inside sole
// is loaded. Test visible skin in world space, including the opposite turn.
const turnActor=await createAri(),turnSkin=turnActor.root.getObjectByName('Skin');
for(const hz of [30,60,120])for(const sign of [-1,1]){
  turnActor.root.position.set(0,0,0);turnActor.root.rotation.y=0;turnActor.reset();
  turnActor.state.phase=sign<0?.67:.17;
  const landmarks=sign<0?[15281,14912]:[13984,13618];
  let start,heading,arc=0,maxHeight=0,minHeight=Infinity,frames=0;
  const drift=[0,0];
  for(let k=0;k<hz*.7;k++){
    const t=k/hz,speed=Math.min(1.43,6.6*t);
    turnActor.root.position.x+=sign*speed/hz;
    turnActor.root.rotation.y=sign*Math.min(2.5,5.5*t);
    turnActor.update(1/hz,{speed,turnRate:sign*5.5,floorAt:()=>0});
    const phase=(turnActor.state.phase+(sign<0?.5:0))%1;
    if(speed<=.70 || phase<=.13 || phase>.43)continue;
    const sole=landmarks.map(i=>turnSkin.getVertexPosition(i,point).applyMatrix4(turnSkin.matrixWorld).clone());
    start??=sole;heading??=turnActor.root.rotation.y;frames++;
    arc=Math.abs(turnActor.root.rotation.y-heading);
    sole.forEach((p,i)=>{
      drift[i]=Math.max(drift[i],1000*Math.hypot(p.x-start[i].x,p.z-start[i].z));
      maxHeight=Math.max(maxHeight,p.y);minHeight=Math.min(minHeight,p.y);
    });
  }
  assert.ok(frames/hz>=.14 && arc>.7,'Missing loaded turning stance');
  assert.ok(Math.max(...drift)<12 && maxHeight<.016 && minHeight>-.002,'Foot slid or lifted during the turn: '+drift);
  console.log('PASS moving turn',hz,sign,'heel/ball travel (mm)',drift.map(n=>+n.toFixed(2)));
}
