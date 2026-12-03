import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {T,bootLocalGame} from './local-game.mjs';
await bootLocalGame();
const {createAri}=await import('../character/ari.js');
const report=[],events={};
const capture=(id,index,pose,label)=>{events[id+'/'+index]={...pose,label,source:'Controlled rig replay'};};
const round=x=>+x.toFixed(2);
const radians=T.MathUtils.degToRad;
for(const rate of [30,60,120,'variable']){
  const actor=await createAri(),heading=.83;
  const skin=actor.root.getObjectByName('Skin');
  let frame=0;
  const dt=()=>rate==='variable'?[1/31,1/56,1/104,1/45,1/77][frame++%5]:1/rate;
  for(const speed of [1.27,2.5]){
    const run=speed>2,marks=run?[0,.14,.27,.65]:[0,.08,.30,.48,.58,.78,.95];
    const samples=[[],[]],best=[marks.map(()=>1),marks.map(()=>1)];
    let flightTime=0,time=0,cycles=0;
    actor.root.position.set(0,0,0);actor.root.rotation.y=heading;actor.reset();
    while(cycles<6){
      const delta=dt(),last=actor.state.phase;
      actor.root.position.x+=delta*speed*Math.sin(heading);actor.root.position.z+=delta*speed*Math.cos(heading);
      actor.update(delta,{speed});
      if(actor.state.phase<last)cycles++;
      if(cycles<2||cycles===6)continue;
      const pose=actor.measureJoints();
      if(pose.sides.every(s=>Math.min(s.heelMm,s.ballMm,s.toeMm)>5))flightTime+=delta;
      time+=delta;
      for(const [side,s] of pose.sides.entries()){
        const phase=(actor.state.phase+.5*side)%1;
        for(const [k,target] of marks.entries()){
          const gap=Math.abs((phase-target+1.5)%1-.5);
          if(gap>=best[side][k])continue;
          best[side][k]=gap;samples[side][k]=s;
          if(!side&&rate===120)capture(run?'run25':'walk',k,pose,'Right stride '+round(100*phase)+'% at '+speed+' m/s');
        }
      }
    }
    const flight=flightTime/time;
    for(const s of samples){
      if(run){
        assert.ok(flight>.07&&flight<.32 && s[1].kneeFlex>32 && s[1].kneeFlex<47 && s[3].kneeFlex>76 && s[3].kneeFlex<115,'Jog loading/swing at '+rate);
        assert.ok(s[3].toeMm>45 && s[1].ankleDorsi>4,'Run clearance or loading direction');
      }else{
        assert.equal(flight,0);
        assert.ok(s[1].kneeFlex>s[0].kneeFlex+5 && s[1].kneeFlex<23 && s[2].kneeFlex<26,'Walking load acceptance or midstance at '+rate);
        assert.ok(s[2].ankleDorsi>2&&s[3].thighForward<-2&&s[3].kneeFlex<26&&s[5].kneeFlex>50&&s[6].kneeFlex<s[5].kneeFlex-32,'Walking direction at '+rate);
        assert.ok(s[4].heelMm>s[4].ballMm+26 && s[5].toeMm>35,'Walking rollover and swing at '+rate);
      }
    }
    report.push({rate,speed,flightPct:round(flight*100),knee:samples.map(side=>side.map(s=>s.kneeFlex))});
  }
  for(const [x,z,speed] of [[1,0,.72],[-1,0,.72],[.71,.71,1.2],[0,-1,1.02]]){
    actor.root.position.set(0,0,0);actor.root.rotation.y=0;actor.reset();
    let width=Infinity,firstAir=null,near=[1,1];
    for(let t=0;t<3.2;){
      const delta=dt();t+=delta;actor.root.position.x+=x*speed*delta;actor.root.position.z+=z*speed*delta;
      actor.update(delta,{speed,directionalSteps:true});const p=actor.measureJoints();
      const feet=p.sides.map(s=>Math.min(s.toeMm,s.ballMm,s.heelMm));
      if(firstAir===null && Math.max(...feet)>7)firstAir=feet[0]>feet[1]?0:1;
      if(t<.75)continue;
      width=Math.min(width,p.points.LeftFoot[0]-p.points.RightFoot[0]);
      assert.ok(Math.min(...feet)>-1.5,'Directional step floor penetration');
      if(rate===120&&(x===1||z===-1)){
        const phase=(actor.state.phase+(x===1?.5:0))%1;
        [.81,.30].forEach((v,k)=>{const gap=Math.abs(phase-v);
          if(gap<near[k]){near[k]=gap;capture(x?'sidestep':'backstep',k,p,k?'New stance foot takes support':'Moving limb clears the floor');}});
      }
    }
    if(Math.abs(x)===1)assert.equal(firstAir,x>0?1:0,'Lateral step must begin with the outgoing foot');
    assert.ok(width>.115,'Ankles crossed during a directional step');
  }
  for(const [id,offset] of [['reach-overhead',[-.10,.36,.26]],['reach-side',[-.23,-.05,.29]]]){
    actor.root.position.set(0,0,0);actor.root.rotation.y=0;actor.reset();
    const shoulder=actor.measureJoints().points.RightArm;
    const wrist=new T.Vector3(...shoulder).add(new T.Vector3(...offset));
    const target=wrist.clone().add(new T.Vector3(0,-.025,.083));
    for(let t=0;t<.85;){const delta=dt();t+=delta;actor.update(delta,{reach:1,reachTarget:target});
      if(rate===120&&t>=.09&&t<.10)capture(id,0,actor.measureJoints(),'Advancing the wrist toward a shoulder-relative target');}
    const p=actor.measureJoints();
    assert.ok(new T.Vector3(...p.points.RightHand).distanceTo(wrist)<.02,'Unloaded wrist missed '+id);
    if(rate===120)capture(id,1,p,'Unloaded wrist at its target');
  }
  for(const sign of [-1,1]){
    actor.root.rotation.y=heading;actor.root.position.set(0,0,0);actor.reset();
    let first=null,lastSide=null,tab=[],t=0;
    while(t<1.8){
      const delta=dt();t+=delta;actor.root.rotation.y=heading+sign*Math.min(Math.PI/2,t*1.9);
      actor.update(delta,{turnRate:t<Math.PI/3.8?sign*1.9:0});
      const p=actor.measureJoints(),h=p.sides.map(s=>Math.min(s.heelMm,s.ballMm,s.toeMm));
      if(Math.max(...h)<7)continue;
      const side=h[1]>h[0]?1:0;
      if(first===null){first=side;if(sign>0&&rate===120)capture('turn',0,p,'Left foot lifts; right foot supports');}
      if(side!==lastSide){tab.push(side);lastSide=side;}
    }
    assert.equal(first,sign>0?1:0,'Inside foot must step first');
    assert.ok(tab.length>=2,'Both feet must reposition');
    if(sign>0&&rate===120)capture('turn',1,actor.measureJoints(),'Feet settle at the new heading');
    actor.reset();const neutral=actor.measureJoints();
    assert.equal(Object.keys(neutral.rotations).length,52);
    for(let t=0;t<1;){const delta=dt();t+=delta;actor.update(delta,{lookYaw:sign*radians(35),lookPitch:-radians(5)});}
    const glance=actor.measureJoints();
    for(const bone of ['Neck','Head'])assert.ok(sign*(glance.rotations[bone][1]-neutral.rotations[bone][1])>9,'Glance direction at '+bone);
    assert.ok(sign*(glance.rotations.Spine2[1]-neutral.rotations.Spine2[1])>1,'Chest follows larger glance');
    assert.ok(glance.rotations.Head[0]<neutral.rotations.Head[0]-1,'Look up pitches the skull up');
    assert.ok(glance.sides.every((s,i)=>Math.abs(s.ballMm-neutral.sides[i].ballMm)<2),'Gaze disturbed a foot');
    if(sign<0&&rate===120){capture('look',0,glance,'35° actor-right, target 5° above horizon');capture('look',1,neutral,'Forward at eye height');}
    const left=sign>0,side=left?'Left':'Right';
    actor.root.rotation.y=0;actor.reset();
    const target=new T.Vector3(sign*.20,1.14,.43),opts={reach:1,reachTarget:target,leftHand:left,fixture:'turn'};
    for(let k=0;k<120;k++)actor.update(1/60,opts);
    const hand=skin.skeleton.bones.find(b=>b.name.endsWith(side+'Hand'));
    const start=hand.getWorldQuaternion(new T.Quaternion());
    const rotation=new T.Quaternion(),axis=new T.Vector3(0,0,1);
    for(let t=0;t<.55;){const delta=dt();t+=delta;
      rotation.setFromAxisAngle(axis,sign*.46*T.MathUtils.smoothstep(t,0,.40));
      actor.update(delta,{...opts,handleTurn:rotation});
    }
    const actual=hand.getWorldQuaternion(new T.Quaternion()).multiply(start.invert());
    assert.ok(T.MathUtils.radToDeg(actual.angleTo(rotation))<3,'Hand must follow signed control travel');
    assert.ok(actor.getIndexPad(new T.Vector3(),left).distanceTo(target)<.006,'Operating finger lost contact');
  }
}
if(process.argv[2])await writeFile(process.argv[2],JSON.stringify(events));
console.log('Signed action checks',JSON.stringify(report));
