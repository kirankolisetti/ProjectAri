import * as T from 'three';
import {createHousehold} from './household.mjs';

const smooth=T.MathUtils.smoothstep;
const stationary={vx:0,vz:0};
const landings=[
  {support:'coffee-table',x:2.238,y:.426,z:2.76,yaw:Math.PI,approach:{x:2.52,z:2.76}},
  {support:'dining-table',x:1.33,y:.76,z:4.85,approach:{x:1.33,z:4.43}},
  {support:'kitchen-sink-cabinet',x:3.10,y:.90,z:9.43,approach:{x:3.1,z:8.98}}
];

export function createHandling(sim,scene,kit){
  const props=createHousehold(sim,scene,kit);
  let age=0, useTime=-1, used=false, returnGrip=null, releaseAge=0;
  const position=new T.Vector3(),rotation=new T.Quaternion(), frameQ=new T.Quaternion();
  const from=new T.Vector3(), fromQ=new T.Quaternion(), angles=new T.Euler();
  const solved=new T.Vector3(), solvedQ=new T.Quaternion(), socketFrame=new T.Quaternion();
  const points=[new T.Vector3(),new T.Vector3()],middle=new T.Vector3();
  const objectGrip={position,rotation,frame:frameQ,amount:0,closure:0,press:0,sockets:[],grasp:''};
  const picks=Array.from(props.entries.values(),o=>({id:o.id,kind:'item',item:o,radius:o.id==='box'?.97:.83,
    label:'Pick up '+o.spec.name,get x(){return o.mesh.position.x;},get z(){return o.mesh.position.z;},
    getTarget(){middle.set(0,0,0);for(let i=0;i<o.sockets.length;i++)middle.add(props.socket(o,i,points[i]));return middle.multiplyScalar(1/o.sockets.length);}
  }));
  function drop(p){if(!props.held)return;if(props.held.powerButton)props.held.powerButton.position.y=.0097;returnGrip=props.held;releaseAge=0;from.copy(position);fromQ.copy(rotation);props.release(p);age=0;useTime=-1;}
  function reset(){props.reset();age=0;useTime=-1;returnGrip=null;releaseAge=0;}
  function use(){if(!props.held?.spec.use || useTime>=0)return false;useTime=0;used=false;return true;}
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
  function prepare(dt,actor,gesture,seated,manualSpeed){
    const o=props.held||gesture?.a.item||returnGrip;
    if(!o)return null;
    objectGrip.sockets=o.sockets;objectGrip.grasp=o.spec.grasp;frameQ.fromArray(o.spec.frame);objectGrip.press=0;
    if(props.held){
      age+=dt;
      let motion=0;
      if(useTime>=0){
        useTime+=dt;motion=smooth(useTime,0,.38)*(1-smooth(useTime,.68,1.15));
        if(useTime>=1.15)useTime=-1;
      }
      position.fromArray(o.spec.carry);position.y-=seated*(o.id==='bucket'||o.id==='case'?.14:.32);
      angles.set(0,0,0,'YXZ');
      if(o.id==='remote'){angles.x=-.17*motion;objectGrip.press=smooth(useTime,.26,.46)*(1-smooth(useTime,.56,.76));o.powerButton.position.y=.0097-.0011*objectGrip.press;}
      if(o.id==='book'||o.id==='bottle'){position.y+=.16*motion;angles.x=-.46*motion;angles.y=.33*motion;}
      if(o.id==='ladle'){
        const theta=2*Math.PI*smooth(useTime,.15,.88);
        position.x+=.055*motion*Math.cos(theta);position.z+=.055*motion*Math.sin(theta);
        angles.x=.43*motion;angles.z=.16*motion*Math.sin(theta);
      }
      if(o.id==='bucket'||o.id==='case')angles.x=.10*Math.min(1,manualSpeed)*Math.sin(actor.state.phase*2*Math.PI);
      actor.root.updateWorldMatrix(true,false);position.applyMatrix4(actor.root.matrixWorld);
      rotation.setFromEuler(angles).premultiply(actor.root.getWorldQuaternion(solvedQ));
      const lift=smooth(age,0,o.id==='box'?.84:.58);
      position.lerpVectors(from,position,lift);rotation.slerpQuaternions(fromQ,rotation,lift);
      // Clear the supporting surface vertically before sweeping sideways.
      position.y+=.075*Math.sin(lift*Math.PI);
      if(gesture?.a.kind==='put'&&!gesture.applied){
        const transfer=smooth(gesture.time,0,.80);
        position.lerp(gesture.a.target,transfer);rotation.slerp(solvedQ.setFromAxisAngle(T.Object3D.DEFAULT_UP,gesture.a.yaw??0),transfer);
      }
      props.constrain(o,position,rotation);objectGrip.amount=objectGrip.closure=1;
    }else if(gesture?.a.kind==='item'&&!gesture.applied){
      returnGrip=null;position.copy(o.mesh.position);rotation.copy(o.mesh.quaternion);
      const t=gesture.time;objectGrip.amount=smooth(t,.08,.52);
      objectGrip.closure=smooth(t,.42,.73);
    }else if(returnGrip){
      releaseAge+=dt;position.copy(from);rotation.copy(fromQ);
      objectGrip.amount=1-smooth(releaseAge,.09,.32);objectGrip.closure=1-smooth(releaseAge,0,.18);
      if(releaseAge>=.32){returnGrip=null;return null;}
    }else return null;
    return objectGrip;
  }
  function after(actor,grip,gesture,toggleTV){
    if(!grip)return;
    const o=props.held||gesture?.a.item;
    if(!o)return;
    if(!props.held && gesture?.a.kind==='item' && !gesture.applied && grip.closure>.998){
      const contacts=o.sockets.map((_,i)=>actor.getObjectSocket(grip,i,points[i],socketFrame));
      if(props.take(o,contacts)){
        age=0;from.copy(o.mesh.position);fromQ.copy(o.mesh.quaternion);
        gesture.applied=true;gesture.latchTime=gesture.time;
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
      if(gesture?.a.kind==='put'&&!gesture.applied&&gesture.time>.78 && solved.distanceTo(gesture.a.target)<.035){
        drop(stationary);gesture.applied=true;gesture.latchTime=gesture.time;
      }
    }
  }
  return {props,picks,prepare,after,reset,drop,use,landing,stance,get using(){return useTime>=0;},get grip(){return objectGrip;}};
}
