import * as T from 'three';
import {roomAt} from './apartment.mjs';
import {createHousehold,stirringPot} from './household.mjs';
import {sustainedSupport} from '../character/grip-measure.mjs';

const smooth=T.MathUtils.smoothstep;
const stationary={vx:0,vz:0};
const landings=[
  {support:'coffee-table',x:2.238,y:.426,z:2.76,yaw:Math.PI,approach:{x:2.52,z:2.76}},
  {support:'dining-table',x:1.33,y:.76,z:4.85,approach:{x:1.33,z:4.43}},
  {support:'kitchen-sink-cabinet',x:3.10,y:.90,z:9.43,approach:{x:3.1,z:8.98}}
];

export function createHandling(sim,scene,kit){
  const props=createHousehold(sim,scene,kit);
  const screen=scene.getObjectByName('Television screen').getWorldPosition(new T.Vector3());
  const pot=new T.Vector3(stirringPot.x,stirringPot.y+stirringPot.rimHeight,stirringPot.z);
  const pickupFrame=new T.Quaternion(),lengthAxis=new T.Vector3(),knuckles=new T.Vector3(),acrossHandle=new T.Vector3();
  const aimBasis=new T.Matrix4(),aimQ=new T.Quaternion(),axis=new T.Vector3(),bowl=new T.Vector3();
  const bowlOffset=new T.Vector3(0,0,.112),up=new T.Vector3(0,1,0);
  let useTarget=null,carryTuck=0,placementLift=0;
  let age=0, useTime=-1, used=false, returnGrip=null, releaseAge=0;
  const position=new T.Vector3(),rotation=new T.Quaternion(), frameQ=new T.Quaternion();
  const placeStart=new T.Vector3(),placeStartQ=new T.Quaternion(),releasedFrame=new T.Quaternion();
  const from=new T.Vector3(), fromQ=new T.Quaternion(), angles=new T.Euler();
  const solved=new T.Vector3(), solvedQ=new T.Quaternion(), socketFrame=new T.Quaternion();
  const points=[new T.Vector3(),new T.Vector3()],middle=new T.Vector3();
  const objectGrip={position,rotation,frame:frameQ,amount:0,closure:0,press:0,sockets:[],grasp:''};
  const picks=Array.from(props.entries.values(),o=>({id:o.id,kind:'item',item:o,radius:o.id==='box'?.97:.83,
    label:'Pick up '+o.spec.name,get x(){return o.mesh.position.x;},get z(){return o.mesh.position.z;},
    getTarget(){middle.set(0,0,0);for(let i=0;i<o.sockets.length;i++)middle.add(props.socket(o,i,points[i]));return middle.multiplyScalar(1/o.sockets.length);}
  }));
  function drop(p){if(!props.held)return;if(props.held.powerButton)props.held.powerButton.position.y=.0097;returnGrip=props.held;releasedFrame.copy(frameQ);releaseAge=0;from.copy(position);fromQ.copy(rotation);props.release(p);age=0;useTime=-1;}
  function reset(){props.reset();carryTuck=0;placementLift=0;age=0;useTime=-1;returnGrip=null;releaseAge=0;useTarget=null;}
  function useIssue(player){
    const o=props.held;
    if(o?.id==='ladle' && Math.hypot(player.x-pot.x,player.z-pot.z)>.55)return 'Move closer to the open saucepan';
    if(o?.id==='remote' && roomAt(player.x,player.z).id!=='living')return 'The TV is in the living room';
    return '';
  }
  function use(player){
    const o=props.held;
    if(!o?.spec.use||useTime>=0)return;
    const issue=useIssue(player);
    if(issue)return issue;
    useTarget=o.id==='remote'?screen:o.id==='ladle'?pot:null;
    useTime=0;used=false;
  }
  function landing(p){
    const o=props.held;
    if(!o)return null;
    const active=landings.find(a=>Math.hypot(p.x-a.approach.x,p.z-a.approach.z)<.45);
    if(active){
      const target=new T.Vector3(active.x,active.y+o.spec.size[1]/2+.003,active.z);
      // Do not stack an object through another loose item.
      if([...props.entries.values()].every(other=>other===o||other.mesh.position.distanceTo(target)>(o.spec.size[0]+other.spec.size[0])*.5+.025)&&
        (!sim.tumbler||Math.hypot(sim.tumbler.x-target.x,sim.tumbler.z-target.z)>.07+o.spec.size[0]*.5))
        return {id:'put-'+o.id,kind:'put',item:o,label:'Set down '+o.spec.name,...active,target};
    }
    return {id:'release-'+o.id,kind:'drop-item',label:'Release '+o.spec.name};
  }
  function stance(p,a,clear){
    if(a.kind!=='item')return null;
    const o=a.item;
    if(o.id==='bottle'){
      const dx=p.x-o.mesh.position.x,dz=p.z-o.mesh.position.z,length=Math.hypot(dx,dz);
      if(length>.01){
        const goal={x:o.mesh.position.x+.37*dx/length,z:o.mesh.position.z+.37*dz/length};
        if(clear(goal.x,goal.z))return goal;
      }
    }
    if(o.sockets.length!==2)return null;
    const forward=new T.Vector3(0,0,1).applyQuaternion(o.mesh.quaternion);
    forward.y=0;forward.normalize();
    for(const distance of [.40,.46,.36]){
      const goal={x:o.mesh.position.x-forward.x*distance,z:o.mesh.position.z-forward.z*distance};
      if(clear(goal.x,goal.z))return goal;
    }
    return null;
  }
  function prepare(dt,actor,gesture,seated,manualSpeed,approach,seat){
    const o=props.held||gesture?.a.item||returnGrip;
    if(!o)return null;
    objectGrip.approaching=gesture?.a.kind==='item' && !props.held && !gesture.applied;
    objectGrip.sockets=o.sockets;objectGrip.grasp=o.spec.grasp;frameQ.fromArray(o.spec.frame);objectGrip.press=0;
    objectGrip.worktop=0;objectGrip.stir=0;
    if(o.id==='ladle'){
      if(!props.held && gesture?.a.kind==='item'){
        // Align the fingers with the approach projected across the shaft.
        // A horizontal utensil can be collected from either side of the counter.
        lengthAxis.set(0,0,-1).applyQuaternion(o.mesh.quaternion);
        knuckles.set(-.22,1.10,0).applyMatrix4(actor.root.matrixWorld);
        knuckles.subVectors(o.mesh.position,knuckles).projectOnPlane(lengthAxis);
        if(knuckles.lengthSq()>.0004){
          knuckles.normalize();acrossHandle.crossVectors(lengthAxis,knuckles);
          pickupFrame.setFromRotationMatrix(aimBasis.makeBasis(acrossHandle,lengthAxis,knuckles));
          pickupFrame.premultiply(solvedQ.copy(o.mesh.quaternion).invert());
        }else pickupFrame.copy(frameQ);
        frameQ.copy(pickupFrame);
      }else if(props.held){
        solvedQ.copy(frameQ);frameQ.copy(pickupFrame).slerp(solvedQ,smooth(age,.08,.72));
      }
    }
    if(props.held){
      age+=dt;
      let motion=0;
      if(useTime>=0){
        const end=o.id==='ladle'?2.08:1.32;
        const facing=useTarget?Math.atan2(useTarget.x-actor.root.position.x,useTarget.z-actor.root.position.z):actor.root.rotation.y;
        if(useTime>0 || seated || Math.cos(facing-actor.root.rotation.y)>.94)useTime+=dt;
        motion=smooth(useTime,0,.39)*(1-smooth(useTime,end-.40,end));
        if(useTime>=end){useTime=-1;useTarget=null;}

      }
      position.fromArray(o.spec.carry);
      if(seat && (o.id==='remote'||o.id==='ladle')){
        // Rest beside the near thigh as the pelvis sinks and moves rearward.
        bowl.set(-.22,seat.seatHeight-seat.support.compression+.32,.25-.12*seat.support.recline);
        position.lerp(bowl,seated);
      }else position.y-=seated*(o.id==='bucket'||o.id==='case'?.14:.32);
      if(o.id==='ladle'){
        // Carry below the waist in open space, then clear the worktop as the pan comes within reach.
        const distance=Math.hypot(actor.root.position.x-pot.x,actor.root.position.z-pot.z);
        position.y-=.075*smooth(distance,.55,1.0)*(1-seated);
      }
      const carry=o.spec.carryEuler;angles.set(carry?.[0]??0,carry?.[1]??0,carry?.[2]??0,'YXZ');
      if(o.id==='remote'){
        position.x+=(.145+.055*seated)*motion;position.z+=(.10-.085*seated)*motion;position.y+=.12*motion;
        objectGrip.press=smooth(useTime,.40,.56)*(1-smooth(useTime,.76,.94));
        o.powerButton.position.y=.0097-.0011*objectGrip.press;
      }
      if(o.id==='book'||o.id==='bottle'){position.y+=.16*motion;angles.x-=.46*motion;angles.y+=.33*motion;}
      if(o.id==='bucket'||o.id==='case')angles.x=.10*Math.min(1,manualSpeed)*Math.sin(actor.state.phase*2*Math.PI);
      actor.root.updateWorldMatrix(true,false);position.applyMatrix4(actor.root.matrixWorld);
      rotation.setFromEuler(angles);
      if(o.id==='ladle' && !seated){
        // Lift the whole swept utensil before the low bowl crosses a worktop.
        // Cover the arc between the previous and requested headings as Ari turns.
        const radius=o.spec.size[2]*.5+.02;
        const top=sim.supportHeightAt(position.x,position.z,actor.root.position.y+1.04,.20,'blocksProps',radius);
        const raise=smooth(top+radius-position.y,0,.10);
        rotation.premultiply(aimQ.setFromEuler(angles.set(-.20*raise,.20*raise,0,'YXZ')));
        const placeWeight=gesture?.a.kind==='put'?1-smooth(gesture.time,0,.35):1;
        objectGrip.worktop=raise*(1-motion)*smooth(age,.12,.58)*placeWeight;
        let bottom=0;
        for(const sample of o.sweep){
          bottom=Math.min(bottom,axis.copy(sample).applyQuaternion(rotation).y,
            axis.copy(sample).applyQuaternion(o.mesh.quaternion).y);
        }
        position.y=Math.max(position.y,top-bottom+.025);
      }
      rotation.premultiply(actor.root.getWorldQuaternion(solvedQ));
      if(o.id==='remote' && useTarget && motion>0){
        aimQ.setFromRotationMatrix(aimBasis.lookAt(screen,position,up));
        rotation.slerp(aimQ,motion);
      }
      if(o.id==='ladle' && useTarget && motion>0){
        objectGrip.stir=motion;
        // Move above the opening first. Lower the bowl through the clear centre,
        // describe one circle, then lift above the rim before drawing it back.
        const descend=smooth(useTime,.43,.67)*(1-smooth(useTime,1.53,1.78));
        const orbit=2*Math.PI*smooth(useTime,.69,1.51);
        const approach=smooth(useTime,0,.41)*(1-smooth(useTime,1.80,2.08));
        const yaw=actor.root.rotation.y-.72+.10*Math.sin(orbit)*descend;
        aimQ.setFromEuler(angles.set(1.33+.035*Math.cos(orbit)*descend,yaw,-.05+.08*Math.sin(orbit)*descend,'YXZ'));
        bowl.set(pot.x+.032*descend*Math.cos(orbit),pot.y+.069-.117*descend,pot.z+.032*descend*Math.sin(orbit));
        bowl.sub(axis.copy(bowlOffset).applyQuaternion(aimQ));
        position.lerp(bowl,approach);rotation.slerp(aimQ,approach);
      }
      if(o.id==='bucket'||o.id==='case'){
        const width=o.id==='bucket'?.215:.118;
        axis.set(actor.root.position.x,position.y,actor.root.position.z);
        const reach=sim.castSegment(axis,position,width,{filter:'blocksProps'});
        const ahead=bowl.set(Math.sin(actor.root.rotation.y),0,Math.cos(actor.root.rotation.y)).multiplyScalar(.56).add(position);
        const travel=sim.castSegment(position,ahead,width,{filter:'blocksProps'});
        const needed=1-smooth(Math.min(reach,travel),.60,1);
        carryTuck=T.MathUtils.lerp(carryTuck,needed,1-Math.exp(-dt*(needed>carryTuck?18:3.5)));
        if(carryTuck>.001){
          bowl.set(-.045,o.spec.carry[1]-.14*seated+.043,.235).applyMatrix4(actor.root.matrixWorld);
          position.lerp(bowl,carryTuck);
        }
      }
      const lift=smooth(age,0,o.id==='box'?.84:.58);
      position.lerpVectors(from,position,lift);rotation.slerpQuaternions(fromQ,solvedQ.copy(rotation),lift);
      // Clear the supporting surface vertically before sweeping sideways.
      position.y+=.075*Math.sin(lift*Math.PI);
      // A low carton can meet the table edge before the feet reach the final
      // stance. Raise the load while taking the last step towards the support.
      const placing=approach?.kind==='put'?approach:gesture?.a.kind==='put'?gesture.a:null;
      const liftTo=placing?Math.max(0,placing.target.y+.053-position.y):0;
      placementLift=T.MathUtils.lerp(placementLift,liftTo,1-Math.exp(-12*dt));
      position.y+=placementLift;
      if(gesture?.a.kind==='put'&&!gesture.applied){
        if(!gesture.startedPlace){
          placeStart.copy(o.mesh.position);placeStartQ.copy(o.mesh.quaternion);
          // The lowest corner of an inclined handle or bowl must clear the top
          // before the hand can carry it across the counter edge.
          let lowest=-o.spec.size[1]/2;
          for(const sample of o.sweep)lowest=Math.min(lowest,axis.copy(sample).applyQuaternion(placeStartQ).y);
          gesture.clearance=Math.max(placeStart.y,gesture.a.y-lowest)+.053;
          gesture.startedPlace=true;
        }
        const t=gesture.time,goal=gesture.a.target,across=smooth(t,.27,.69);
        const clearance=gesture.clearance;
        position.lerpVectors(placeStart,goal,across);
        position.y=T.MathUtils.lerp(placeStart.y,clearance,smooth(t,0,.26));
        position.y=T.MathUtils.lerp(position.y,goal.y,smooth(t,.70,.96));
        rotation.copy(placeStartQ).slerp(solvedQ.setFromAxisAngle(up,gesture.a.yaw??0),smooth(t,.16,.56));
      }
      if(o.id==='ladle'){
        // Once the bowl clears a counter edge, finish the turn from the last
        // feasible tool orientation over time.
        rotation.copy(solvedQ.copy(o.mesh.quaternion).rotateTowards(rotation,8*dt));
      }
      props.constrain(o,position,rotation);objectGrip.amount=objectGrip.closure=1;
    }else if(gesture?.a.kind==='item'&&!gesture.applied){
      returnGrip=null;position.copy(o.mesh.position);rotation.copy(o.mesh.quaternion);
      const t=gesture.time;objectGrip.amount=smooth(t,.08,.52);
      objectGrip.closure=smooth(t,...o.spec.pickupClose);
    }else if(returnGrip){
      releaseAge+=dt;position.copy(from);rotation.copy(fromQ);frameQ.copy(releasedFrame);
      objectGrip.amount=1-smooth(releaseAge,.09,.32);objectGrip.closure=1-smooth(releaseAge,0,.18);
      if(releaseAge>=.32){returnGrip=null;return null;}
    }else return null;
    return objectGrip;
  }
  function after(actor,grip,gesture,toggleTV){
    props.carryBase.copy(actor.root.position);
    if(!grip)return;
    const o=props.held||gesture?.a.item;
    if(!o)return;
    if(!props.held && gesture?.a.kind==='item' && !gesture.applied){
      if(grip.closure<=.80){gesture.padContactSince=null;return;}
      const contacts=o.sockets.map((_,i)=>actor.getObjectSocket(grip,i,points[i],socketFrame));
      const near=contacts.every((p,i)=>p.distanceToSquared(props.socket(o,i,middle))<.008**2);
      const supported=sustainedSupport(gesture,near && actor.hasGripSupport(o.id,o.mesh.position,o.mesh.quaternion,o.sockets,grip.frame));
      if(supported && grip.closure>.998 && props.take(o,contacts)){
        age=0;carryTuck=0;placementLift=0;from.copy(o.mesh.position);fromQ.copy(o.mesh.quaternion);
        gesture.applied=true;gesture.latchTime=gesture.time;o.supportBeforeLiftMs=(gesture.time-gesture.padContactSince)*1000;
      }
    }else if(props.held){
      actor.getObjectPose(grip,solved,solvedQ);props.follow(solved,solvedQ);
      if(o.powerButton && grip.press>.8 && !used){
        const tip=o.mesh.worldToLocal(actor.getRemoteThumbPad(points[0]));
        const button=o.powerButton.position;
        if(Math.hypot(tip.x-button.x,tip.z-button.z)<.004 && Math.abs(tip.y-button.y-.001)<.002){
          toggleTV();used=true;
        }
      }
      if(gesture?.a.kind==='put'&&!gesture.applied&&gesture.time>.92 && solved.distanceTo(gesture.a.target)<.009){
        const gaps=o.sockets.map((_,i)=>actor.getObjectSocket(grip,i,points[i],socketFrame).distanceTo(props.socket(o,i,middle)));
        if(gaps.some(g=>g>.008))return;
        o.setDownGapsMm=gaps.map(g=>1000*g);
        drop(stationary);gesture.applied=true;gesture.latchTime=gesture.time;
      }
    }
  }
  return {props,picks,prepare,after,reset,drop,use,useIssue,landing,stance,get bulky(){return props.held?.blocker && age>.87;},get target(){return useTime>=0?useTarget:null;},get using(){return useTime>=0;},get useTime(){return useTime;},screen,pot,get grip(){return objectGrip;}};
}
