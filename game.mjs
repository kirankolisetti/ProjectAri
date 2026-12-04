import * as T from 'three'
import {setupUI} from './ui.mjs'
import {createAri,measureTumblerGrip} from './character/ari.js'
import {ApartmentSimulation} from './simulation.mjs'
import {roomAt,spawn,tumblerSpawn,buildApartment} from './world/apartment.mjs'
import {buildLiving} from './world/living.mjs'
import {measureHouseholdGrip,wristRings,measureWristRings,handGeometry,fingerSections,measureFingerSections,sustainedSupport} from './character/grip-measure.mjs'
import {createHandling} from './world/handling.mjs'
import {buildWetrooms} from './world/wetrooms.mjs'
import {bakeIndirect} from './world/indirect.mjs'
import {createFloorReflection} from './world/floor-reflection.mjs'
import {createKit} from './world/kit.mjs'
import {createRenderer,lightApartment,batchRoomMeshes} from './world/rendering.mjs'

const canvas=document.querySelector('#view'), keys=new Set()
const ui=setupUI({start:()=>play(),pause:()=>pause(),resume:()=>play(),reset:()=>restart(),interact:()=>interact(),drink:()=>drink(),cycleView:()=>cycleView()})
const scene=new T.Scene(),camera=new T.PerspectiveCamera(56,1,.048,48)
let renderer,display,ari,kit,sim,handling,cupMesh,floorReflection,state='loading'
let yaw=.45,pitch=.21,firstPerson=false,clock=0,last=0,bodyYaw=Math.PI+.45
let seat,seatAmount=0,seatAlignedTime=0,standingUp=false,task=null,gesture=null,candidate=null,drag=null
let seatFootwork=0,seatStepBack=0
let selectedAction=null
let riseTime=0,prepareRise=false,riseLeanShown=false
let sipTime=null,sipAmount=0
let downButtons=[],turnVelocity=0,slowTime=0,fastTime=0,pixelScale=Math.min(1.35,window.devicePixelRatio||1)
const actions=[],supports=[],updates=[],pHand=new T.Vector3(),actingPalm=new T.Vector3(),reach=new T.Vector3()
const cupCenter=new T.Vector3(),cupRotation=new T.Quaternion()
const eyeForAttention=new T.Vector3(),renderedPlayer={x:0,z:0}
let attendedId=null
let riseMeasurement=null
let lastCupContact=null, lastFixtureContact=null
const fixturePad=new T.Vector3(), fixtureDelta=new T.Quaternion()
const floorAt=(x,z,approach=0)=>sim.supportHeightAt(x,z,sim.player.y+.16,approach)
const cupPick={grasp:'tumbler',padDriven:true,sockets:[new T.Vector3()],frame:new T.Quaternion(),position:new T.Vector3(),rotation:new T.Quaternion(),amount:0,closure:0}
const cupUp=new T.Vector3(),cupFront=new T.Vector3(),cupSide=new T.Vector3(), cupBasis=new T.Matrix4()
const cupLatchRotation=new T.Quaternion(),carryRotation=new T.Quaternion(),shoulderForCup=new T.Vector3()
const cameraAnchor=new T.Vector3(),cameraEnd=new T.Vector3(),cameraAim=new T.Vector3(),armAnchor=new T.Vector3()
let cameraDistance=2.3, cameraOffset=0, cameraFresh=true
const shoulderAngles=[.65,-.65,1.17,-1.17,1.75,-1.75,2.35,-2.35,Math.PI]
const activeKeys=new Set(['KeyW','KeyA','KeyS','KeyD','ArrowLeft','ArrowRight','ArrowUp','ArrowDown','ShiftLeft','ShiftRight','KeyE','KeyF','KeyQ','KeyC','KeyV','Escape'])
const ignoreFurniture=[]
const damp=(a,b,k,dt)=>a+(b-a)*(1-Math.exp(-k*dt))
const clamp=T.MathUtils.clamp
function angleDiff(a,b){return Math.atan2(Math.sin(b-a),Math.cos(b-a))}
const constrainCup=(from,to)=>sim.constrainCup(from,to)
function face(v,dt){const d=angleDiff(bodyYaw,v),wanted=clamp(d,-dt*5.5,dt*5.5);const step=handling?.bulky?handling.props.limitTurn(sim.player,wanted):wanted;bodyYaw+=step;turnVelocity=dt?step/dt:0}
function releaseInputs(){
  keys.clear();ui.touch.x=ui.touch.z=0
  if(drag && canvas.hasPointerCapture(drag.id))canvas.releasePointerCapture(drag.id)
  drag=null
}
function play(){
  if(!ari||!['ready','paused'].includes(state))return
  state='playing';last=performance.now();releaseInputs();ui.playing();canvas.focus({preventScroll:true})
}
function pause(){
  if(state!=='playing')return
  state='paused';releaseInputs();ui.paused()
}
function restart(){
  if(!ari||state!=='paused')return
  sim.placePlayer(spawn);sim.spawnTumbler(tumblerSpawn)
  for(const a of actions){a.on=Boolean(a.initial);a.control?.pose(a.momentary?0:Number(a.on));a.onChange?.(a.on,true)}
  seat=null;gesture=null;task=null;seatAmount=0;seatFootwork=0;seatStepBack=0;standingUp=false;prepareRise=false;riseTime=0
  sipTime=null;sipAmount=0;lastCupContact=null;lastFixtureContact=null;riseMeasurement=null
  for(const a of supports)a.support.reset();
  handling.reset();selectedAction=null;
  firstPerson=false;bodyYaw=Math.PI+.45;yaw=.45;pitch=.21;cameraOffset=0;cameraFresh=true
  ari.root.position.set(spawn.x,0,spawn.z);ari.root.rotation.y=bodyYaw
  ari.reset();turnVelocity=0;clock=0;candidate=null
  state='paused';play()
}
function toggleTVFromRemote(){
  const {x,z}=sim.player;
  if(roomAt(x,z).id!=='living'){ui.toast('The TV is in the living room');return;}
  const tv=actions.find(a=>a.id==='television');tv.on=!tv.on;tv.onChange(tv.on);
}
function cycleView(){
  if(state!=='playing')return
  firstPerson=!firstPerson;cameraOffset=0;cameraFresh=true
  if(firstPerson){yaw=bodyYaw-Math.PI;pitch=.035}
  else pitch=.21
  ui.toast(firstPerson?'First person':'Third person')
}
window.addEventListener('keydown',e=>{
  if(!activeKeys.has(e.code)||document.querySelector('dialog[open]'))return
  if(state!=='playing'){
    if(state==='paused'&&e.code==='Escape'&&!e.repeat){e.preventDefault();play()}
    return
  }
  e.preventDefault();keys.add(e.code)
  if(e.repeat)return
  if(e.code==='Escape')pause()
  if(e.code==='KeyC')cycleView()
  if(e.code==='KeyQ')nearest(true)
  if(e.code==='KeyE')interact()
  if(e.code==='KeyF')drink()
})
window.addEventListener('keyup',e=>keys.delete(e.code))
window.addEventListener('blur',()=>{releaseInputs();pause()})
document.addEventListener('visibilitychange',()=>{if(document.hidden){releaseInputs();pause()}})
canvas.addEventListener('pointerdown',e=>{
  if(state!=='playing'||drag||e.button!==0)return
  drag={id:e.pointerId,x:e.clientX,y:e.clientY};canvas.setPointerCapture(e.pointerId);canvas.focus()
})
canvas.addEventListener('pointermove',e=>{
  if(!drag||drag.id!==e.pointerId)return
  yaw-=(e.clientX-drag.x)*.005;pitch=clamp(pitch+(e.clientY-drag.y)*.004,-.70,.90)
  drag.x=e.clientX;drag.y=e.clientY
})
for(const name of ['pointercancel','pointerup','lostpointercapture'])canvas.addEventListener(name,e=>{if(drag?.id===e.pointerId)drag=null})
canvas.addEventListener('webglcontextlost',event=>{
  event.preventDefault();releaseInputs();state='lost';ui.fail('The graphics context was interrupted. Reload to return to the apartment.')
})
function padInput(dt){
  // The endurance route supplies keyboard input. A gamepad used elsewhere on
  // the desktop can still send both sticks and buttons to the visible tab.
  const pad=!document.documentElement.dataset.endurance &&
    Array.from(navigator.getGamepads?.()||[]).find(p=>p&&p.connected)
  if(!pad){downButtons=[];return {x:0,z:0,run:false}}
  const buttons=pad.buttons.map(b=>b.pressed),press=i=>buttons[i]&&!downButtons[i]
  if(!document.querySelector('dialog[open]')){
    if(press(9)){if(state==='playing')pause();else if(state==='paused'||state==='ready')play()}
    else if(state==='playing'){if(press(0))interact();if(press(5))nearest(true);if(press(2))drink();if(press(3))cycleView()}
    else if(state==='ready'&&press(0))play()
  }
  downButtons=buttons
  const axis=i=>{const a=pad.axes[i]||0;return Math.abs(a)>.18?Math.sign(a)*(Math.abs(a)-.18)/.82:0}
  if(state==='playing'){yaw-=axis(2)*dt*2.35;pitch=clamp(pitch+axis(3)*dt*1.6,-.7,.9)}
  return {x:axis(0),z:axis(1),run:buttons[4],inspectEyes:buttons[11]}
}
function label(a){return typeof a.label==='function'?a.label(a.on):a.label}
function targetOf(a){
  return a.control?.point()||a.getTarget?.()||a.reachTarget||a.target||a.reach||{x:a.x,y:1.04,z:a.z}
}
function visibleFromPlayer(a){
  if(a.kind==='cup'||a.kind==='item')return roomAt(a.x,a.z).id===roomAt(sim.player.x,sim.player.z).id
  const p=sim.player,t=targetOf(a)
  if(!a.getTarget && roomAt(a.x,a.z).id!==roomAt(p.x,p.z).id)return false
  const from={x:p.x,y:p.y+1.19,z:p.z},to={x:t.x,y:t.y??1.04,z:t.z}
  return sim.castSegment(from,to,0,{ignoreIds:[...ignoreFurniture,a.id]})>.92
}
const cupAction={id:'tumbler',kind:'cup',radius:1.06,label:'Pick up steel tumbler',x:0,z:0,getTarget:()=>sim.tumbler}
// Clear landing spots away from the dining plant, sink cutout, stove and jars.
const cupPlaces=[
  {id:'place-dining',kind:'place',label:'Put tumbler on dining table',support:'dining-table',x:1.34,z:4.85,approach:{x:1.34,z:4.43}},
  {id:'place-kitchen',kind:'place',label:'Put tumbler on kitchen counter',support:'kitchen-sink-cabinet',x:3.05,z:9.39,approach:{x:3.05,z:8.98}}
]
const dropCup={id:'release',label:'Release steel tumbler',kind:'drop'}
function canPlaceCup(a){
  const p=sim.player,from={x:p.x,y:p.y+1.30,z:p.z}
  return a.target && Math.hypot(p.x-a.approach.x,p.z-a.approach.z)<.53 &&
    sim.castSegment(from,a.target,.025,{filter:'blocksProps'})>.999 && clearWay(p,a.approach)
}
function releaseAtSurface(a,dt){
  const cup=sim.tumbler,target=a.target
  if(Math.hypot(cup.x-target.x,cup.z-target.z)<.028 && Math.abs(cup.y-target.y)<.0035){
    return sim.drop(cupCenter)
  }
  // Lower the actual grip onto the support before restoring rigid-body gravity.
  // IK is solved at the wrist; the palm lies slightly farther along the hand.
  const gain=1-Math.exp(-12*dt)
  reach.x+=clamp(target.x-cup.x,-.025,.025)*gain
  reach.y+=clamp(target.y-cup.y,-.035,.035)*gain
  reach.z+=clamp(target.z-cup.z,-.025,.025)*gain
  return false
}
function nearest(cycle=false){
  const carried=handling.props.held, held=sim.tumbler.held
  let preferred=held&&cupPlaces.find(canPlaceCup)
  if(carried){
    const landing=handling.landing(sim.player)
    if(carried.sockets.length===2)return landing
    preferred=actions.find(a=>a.kind==='seat'&&Math.hypot(a.x-sim.player.x,a.z-sim.player.z)<a.radius*.77&&visibleFromPlayer(a))||landing
  }
  cupAction.x=sim.tumbler.x;cupAction.z=sim.tumbler.z
  const choices=[]
  for(const a of [...actions,cupAction,...handling.picks]){
    if(carried && !(a.gripSide||a.control))continue
    if(held && !(a.gripSide||a.control||a.kind==='seat'))continue
    const p=sim.player,dx=a.x-p.x,dz=a.z-p.z,d=Math.hypot(dx,dz)
    if(d>a.radius||!visibleFromPlayer(a))continue
    const front=d>.01?(dx*Math.sin(bodyYaw)+dz*Math.cos(bodyYaw))/d:1
    const cost=d/a.radius+(1-front)*.12
    choices.push({a,cost})
  }
  choices.sort((a,b)=>a.cost-b.cost)
  if(preferred)choices.unshift({a:preferred,cost:0})
  else if(held)choices.push({a:dropCup,cost:1})
  if(cycle&&choices.length>1){
    const old=choices.findIndex(x=>x.a.id===(selectedAction??choices[0].a.id))
    selectedAction=choices[(old+1)%choices.length].a.id
  }
  const chosen=choices.find(x=>x.a.id===selectedAction)
  if(!chosen)selectedAction=null
  return chosen?.a||choices[0]?.a||(held?dropCup:null)
}
function clearStance(x,z){
  return !sim.querySolid({x,y:sim.player.y+.17,z},sim.player.radius,1.50)
}
function clearWay(a,b){
  const n=Math.max(1,Math.ceil(Math.hypot(b.x-a.x,b.z-a.z)/.075))
  for(let i=1;i<=n;i++)if(!clearStance(a.x+(b.x-a.x)*i/n,a.z+(b.z-a.z)*i/n))return false
  return true
}
// Local steering only for the final step into a seat or to reach a handle.
function approachRoute(goal){
  const p=sim.player
  if(clearWay(p,goal))return [goal]
  let route=null,length=Infinity
  for(let j=0;j<16;j++){
    const theta=j*Math.PI/8
    for(const r of [.35,.65,.95]){
      const mid={x:p.x+r*Math.cos(theta),z:p.z+r*Math.sin(theta)}
      const len=r+Math.hypot(mid.x-goal.x,mid.z-goal.z)
      if(len<length && clearWay(p,mid) && clearWay(mid,goal)){route=[mid,goal];length=len}
    }
  }
  return route
}
function findStance(a){
  if(a.kind==='put' && a.item.sockets.length===1){
    // Leave a little elbow bend at the low edge of a table. Test the actual
    // floor clearance before moving the feet closer to the support.
    const dx=a.target.x-a.approach.x,dz=a.target.z-a.approach.z,d=Math.hypot(dx,dz)
    if(d>.05){
      const x=a.approach.x+.045*dx/d,z=a.approach.z+.045*dz/d
      if(clearStance(x,z))return {x,z}
    }
  }
  if(a.approach)return a.approach
  const gripStance=handling.stance(sim.player,a,clearStance);if(gripStance)return gripStance
  const p=sim.player,t=targetOf(a)
  let best=null,cost=Infinity
  const preferredAngle=Math.atan2(p.z-t.z,p.x-t.x)
  for(const offset of [0,.30,-.30,.60,-.60,.95,-.95,1.35,-1.35,1.8,-1.8,2.4,-2.4,Math.PI]){
    for(const r of (a.kind==='cup'||a.kind==='item')&&t.y-p.y<.30?[.33,.38,.43]:a.gripSide?[.37,.42]:[.45,.53,.61]){
      const x=t.x+r*Math.cos(preferredAngle+offset),z=t.z+r*Math.sin(preferredAngle+offset)
      const d=Math.hypot(x-p.x,z-p.z)+.05*Math.abs(offset)
      if(d<cost&&clearStance(x,z)&&clearWay(p,{x,z})){best={x,z};cost=d}
    }
  }
  return best
}
function drink(){
  if(state==='playing'&&handling?.props.held&&!task&&!gesture&&(!seat||seatAmount===1&&!standingUp)){const hint=handling.use(sim.player);if(hint)ui.toast(hint);return}
  if(state==='playing' && sim.tumbler.held && sipTime===null && !task && !gesture && (!seat||seatAmount===1&&!standingUp))sipTime=0
}
function interact(){
  if(state!=='playing' || task || gesture || sipTime!==null||handling.using)return
  if(seat){
    if(!standingUp){standingUp=true;prepareRise=seatAmount===1;riseTime=0;riseLeanShown=false;riseMeasurement={start:clock,lift:null,samples:0,maxPitch:-90,minHipY:Infinity,maxHipY:-Infinity};ui.prompt('')}
    return
  }
  const a=nearest();if(!a)return
  if(a.kind==='drop-item'){handling.drop(sim.player);return}
  if(a.kind==='drop'){
    ari.getCupPose(cupCenter,cupRotation);sim.drop(cupCenter,{x:sim.player.vx,y:-.06,z:sim.player.vz});return
  }
  const end=findStance(a),route=end&&approachRoute(end)
  if(!route){ui.toast('Step closer to '+(a.kind==='cup'?'the tumbler':'the control'));return}
  const pickup=a.kind==='cup'||a.kind==='item'
  task={a,route,age:0,origin:{x:sim.player.x,z:sim.player.z},pickupAt:pickup?new T.Vector3().copy(targetOf(a)):null}
}
function beginContact(a,origin){
  if(a.kind==='seat'){
    seat=a;standingUp=false;prepareRise=false;riseTime=0;seatAmount=0;seatAlignedTime=0
    seatFootwork=0;seatStepBack=0
    return
  }
  const t=targetOf(a);reach.set(t.x,t.y??1.04,t.z)
  gesture={a,time:0,applied:false,leftHand:Boolean((a.control||a.gripSide)&&(sim.tumbler.held||handling.props.held)),gripSide:a.gripSide?.(sim.player),retreat:a.retreat?.(origin)}
  if(a.control && a.control.type!=='press')gesture.startInverse=a.control.orientation(new T.Quaternion()).invert()
}
function move(dt,pad){
  const p=sim.player
  let x=Number(keys.has('KeyD'))-Number(keys.has('KeyA'))+ui.touch.x+pad.x
  let z=Number(keys.has('KeyS')||keys.has('ArrowDown'))-Number(keys.has('KeyW')||keys.has('ArrowUp'))+ui.touch.z+pad.z
  const manual=Math.hypot(x,z)>.09
  yaw+=dt*1.88*(Number(keys.has('ArrowLeft'))-Number(keys.has('ArrowRight')))
  if(manual)selectedAction=null
  if(manual&&task)task=null
  if(manual&&gesture&&!gesture.applied){
    const a=gesture.a
    a.control?.pose(a.momentary?0:Number(a.on))
    gesture=null
  }
  const sideOrBack=firstPerson&&(z>0||Math.abs(x)>Math.abs(z))
  if(firstPerson){x*=.62;if(z>0)z*=.74}
  const cos=Math.cos(yaw),sin=Math.sin(yaw)
  let dx=x*cos+z*sin,dz=-x*sin+z*cos
  let run=!sideOrBack&&(keys.has('ShiftLeft')||keys.has('ShiftRight')||pad.run)
  if(task){
    task.age+=dt
    // Loose objects can roll while Ari walks up to them. Replan from the
    // current feet and keep the original timeout and ownership boundary.
    if(task.pickupAt && task.pickupAt.distanceTo(targetOf(task.a))>.055){
      const end=findStance(task.a),route=end&&approachRoute(end)
      if(route)task.route=route
      task.pickupAt.copy(targetOf(task.a))
    }
    const wp=task.route[0],ox=wp.x-p.x,oz=wp.z-p.z,d=Math.hypot(ox,oz)
    if(d<.043){task.route.shift();if(!task.route.length){const end=task;task=null;if(!end.retreat)beginContact(end.a,end.origin)}dx=dz=0}
    else if(task.age>4.1){task=null;ui.toast('Move closer and try again');dx=dz=0}
    else{const gain=Math.min(.88,d*4);dx=gain*ox/d;dz=gain*oz/d;run=false}
  }
  const carried=handling.props.held
  if(carried?.id==='box'){dx*=.64;dz*=.64;run=false}
  const locked=Boolean(seat||gesture&&!gesture.releasedAt||handling.using&&carried?.id==='ladle')
  ari.getCupPose(cupCenter,cupRotation);sim.advance(dt,{x:dx,z:dz,run,locked,limitStep:handling.bulky?handling.props.limitStep:null,hand:cupCenter})
  handling.props.sync()
  if(gesture?.a.kind==='item' && !gesture.applied)reach.copy(targetOf(gesture.a))
  turnVelocity=0
  if(gesture?.a.control)reach.copy(gesture.a.control.point())
  if(gesture?.gripSide&&!gesture.releasedAt)reach.copy(gesture.a.getTarget(gesture.gripSide))
  if(seat)face(seat.seat.yaw,dt)
  else if(task?.retreat){const t=targetOf(task.a);face(Math.atan2(t.x-p.x,t.z-p.z),dt)}
  else if(gesture&&!gesture.releasedAt)face(Math.atan2(reach.x-p.x,reach.z-p.z),dt)
  else if(handling.target)face(Math.atan2(handling.target.x-p.x,handling.target.z-p.z),dt)
  else if(firstPerson){
    const heading=yaw+Math.PI, offset=angleDiff(bodyYaw,heading)
    const freeLook=.64*(1-T.MathUtils.smoothstep(p.speed,.035,.35))
    if(Math.abs(offset)>freeLook)face(heading-Math.sign(offset)*freeLook,dt)
  }
  else if(p.speed>.035){
    const travelYaw=Math.atan2(p.vx,p.vz)
    // Short steering corrections change travel immediately. Let the body settle into the turn.
    face(task ? travelYaw : bodyYaw+damp(0,angleDiff(bodyYaw,travelYaw),8,dt),dt)
  }
  else if(manual&&handling.bulky)face(Math.atan2(dx,dz),dt)
  sim.samplePlayerXZ(renderedPlayer)
  let y=damp(ari.root.position.y,ari.state.groundMid??p.y,12,dt),xx=renderedPlayer.x,zz=renderedPlayer.z,riseLoad=0
  if(seat){
    // Finish the pivot and its last footfall before moving weight onto furniture.
    if(Math.abs(angleDiff(bodyYaw,seat.seat.yaw))<.015)seatAlignedTime+=dt
    if(standingUp)riseTime+=dt
    // At a settled seat the torso and free hands load the thighs before
    // liftoff. A player reversing a partial descent is already transferring weight.
    if(standingUp && prepareRise)
      riseLoad=T.MathUtils.smoothstep(riseTime,0,.24)*(1-T.MathUtils.smoothstep(riseTime,.30,.72))
    const forwardX=Math.sin(seat.seat.yaw),forwardZ=Math.cos(seat.seat.yaw)
    if(!standingUp && seatAlignedTime>=.16 && (seatFootwork>0 || ari.state.readyToSit)){
      if(seatFootwork===0){
        const edgeDistance=(xx-seat.frontEdge.x)*forwardX+(zz-seat.frontEdge.z)*forwardZ
        const heelRoom=.105+.35*(seat.seatHeight-.48)
        seatStepBack=clamp(edgeDistance-heelRoom,0,.30)
      }
      seatFootwork=Math.min(1,seatFootwork+dt/.62)
    }
    if(standingUp && seatAmount===0)seatFootwork=Math.max(0,seatFootwork-dt/.62)
    if((!prepareRise || riseTime>=.24 && riseLeanShown) && (standingUp || seatFootwork===1))
      seatAmount=clamp(seatAmount+dt*(standingUp?-.98:1.17),0,1)
    if(standingUp && prepareRise && seatAmount<1 && riseMeasurement?.lift===null)riseMeasurement.lift=clock;
    const t=seatAmount*seatAmount*(3-2*seatAmount)
    const backing=seatStepBack*T.MathUtils.smoothstep(seatFootwork,0,1)
    xx-=forwardX*backing;zz-=forwardZ*backing
    xx=T.MathUtils.lerp(xx,seat.seat.x,t);zz=T.MathUtils.lerp(zz,seat.seat.z,t)
    if(standingUp&&seatAmount===0&&seatFootwork===0){seat=null;standingUp=false}
  }
  for(const a of supports)a.support.advance(dt,seat===a?seatAmount:0,seat===a?riseLoad:0);
  let reachAmount=0
  if(gesture){
    gesture.time+=dt
    const t=gesture.time
    reachAmount=T.MathUtils.smoothstep(t,.02,.40)
    if(gesture.releasedAt)reachAmount*=1-T.MathUtils.smoothstep(t-gesture.releasedAt,0,.20)
    else if(gesture.a.kind==='place'){
      if(gesture.applied)reachAmount*=1-T.MathUtils.smoothstep(t-gesture.latchTime,.04,.40)
    }else if(['cup','item','put'].includes(gesture.a.kind)){
      if(gesture.applied)reachAmount*=1-T.MathUtils.smoothstep(t-gesture.latchTime,.09,.48)
    }else if(gesture.a.control){
      if(gesture.applied)reachAmount*=1-T.MathUtils.smoothstep(t-gesture.latchTime,.04,.35)
    }else if(!gesture.gripSide)reachAmount*=1-T.MathUtils.smoothstep(t,.63,1.03)
  }
  if(sipTime!==null){
    sipTime+=dt
    sipAmount=T.MathUtils.smoothstep(sipTime,0,.65)*(1-T.MathUtils.smoothstep(sipTime,.95,1.65))
    if(sipTime>=1.65){sipTime=null;sipAmount=0}
  }
  ari.root.position.set(xx,y,zz);ari.root.rotation.y=bodyYaw
  ari.getHandPosition(actingPalm,gesture?.leftHand)
  const gripAmount=gesture?.gripSide ? reachAmount*(gesture.applied?1:1-T.MathUtils.smoothstep(actingPalm.distanceTo(reach),.035,.095)) : 0
  let objectGrip=handling.prepare(dt,ari,gesture,seatAmount,p.speed,task?.a,seat)
  const takingCup=gesture?.a.kind==='cup'&&!gesture.applied
  if(takingCup){
    cupPick.position.copy(sim.tumbler)
    cupUp.set(0,1,0).applyQuaternion(sim.tumbler.quaternion)
    shoulderForCup.set(-.18,.99,.03).applyMatrix4(ari.root.matrixWorld)
    cupFront.copy(cupPick.position).sub(shoulderForCup)
    cupFront.addScaledVector(cupUp,-cupUp.dot(cupFront))
    if(cupFront.lengthSq()<.01)cupFront.set(Math.cos(bodyYaw),0,-Math.sin(bodyYaw)).cross(cupUp)
    cupFront.normalize().applyAxisAngle(cupUp,-.65);cupSide.crossVectors(cupUp,cupFront).normalize()
    cupPick.rotation.setFromRotationMatrix(cupBasis.makeBasis(cupSide,cupUp,cupFront))
    cupPick.amount=T.MathUtils.smoothstep(gesture.time,.08,.51)
    cupPick.closure=clamp((gesture.time-.40)/.50,0,1)
    objectGrip=cupPick
  }
  const liftingCup=gesture?.a.kind==='cup'&&gesture.applied
  if(liftingCup){
    const t=T.MathUtils.smoothstep(gesture.time-gesture.latchTime,0,.46)
    ari.root.getWorldQuaternion(carryRotation);carryRotation.slerpQuaternions(cupLatchRotation,carryRotation,t)
  }
  const handleTurn=gesture?.startInverse ? gesture.a.control.orientation(fixtureDelta).multiply(gesture.startInverse) : null
  let lookYaw=firstPerson?angleDiff(bodyYaw,yaw+Math.PI):0,lookPitch=firstPerson?pitch:0
  const intention=gesture?.a || (!task?.retreat && task?.a) || (seat && !standingUp && seatAmount<.55 ? seat : null)
  const attended=handling.target || (intention && (intention.seat || targetOf(intention)))
  attendedId=!firstPerson && attended ? (handling.using?handling.props.held?.id:intention?.id) : null
  if(attendedId){
    const eye=ari.getEyePosition(eyeForAttention),dx=attended.x-eye.x,dz=attended.z-eye.z
    const horizontal=angleDiff(bodyYaw,Math.atan2(dx,dz))
    // A seat behind the shoulders should not drive a backwards head turn.
    const visible=1-T.MathUtils.smoothstep(Math.abs(horizontal),1.35,2.5)
    lookYaw=horizontal*visible
    lookPitch=Math.atan2(eye.y-(attended.y??intention?.seatHeight??1.04),Math.hypot(dx,dz))*visible
  }else if(!firstPerson && manual && p.speed>.09 && !seat && !gesture && !task){
    // Lead a genuine change of travel direction rather than looking at each key transition.
    const next=angleDiff(bodyYaw,Math.atan2(p.vx,p.vz))
    lookYaw=.30*next*(1-T.MathUtils.smoothstep(Math.abs(next),1.6,2.7))
  }
  ari.update(dt,{floorAt,directionalSteps:firstPerson||Boolean(task?.retreat),handleTurn,fixture:gesture?.a.control?.type,objectGrip,carryRotation:liftingCup?carryRotation:null,speed:locked?0:p.speed,seated:seatAmount,riseLoad,plantForSeat:!!seat&&seatFootwork>0,seatFootwork,seatStepBack,seatHeight:seat?.seatHeight??.46,compression:seat?.support.compression??0,recline:seat?.support.recline??0,holding:sim.tumbler.held,
    lookYaw,lookPitch,attending:Boolean(attendedId),preciseContact:Boolean(takingCup || gesture && !gesture.applied || sipAmount>.78),
    reach:reachAmount,reachTarget:gesture?reach:undefined,leftHand:gesture?.leftHand,constrainCup,grip:gripAmount,sip:sipAmount,turnRate:turnVelocity})
  handling.after(ari,objectGrip,gesture,toggleTVFromRemote)
  ari.getHandPosition(pHand)
  ari.getHandPosition(actingPalm,gesture?.leftHand)
  if(sim.tumbler.held){
    ari.getCupPose(cupCenter,cupRotation)
    sim.followHand(cupCenter,cupRotation)
  }
  if(gesture?.a.control && !gesture.applied){
    const {a}=gesture
    ari.getIndexPad(fixturePad,gesture.leftHand)
    const gap=fixturePad.distanceTo(a.control.point())
    if(gap<=.006 && reachAmount>.98){
      if(gesture.contactAt==null){gesture.contactAt=clock;gesture.firstGap=gap;gesture.stroke=0;gesture.maxGap=0}
      gesture.maxGap=Math.max(gesture.maxGap,gap)
      gesture.stroke=Math.min(1,gesture.stroke+dt/(a.control.type==='press'?.10:.19))
      const travel=T.MathUtils.smoothstep(gesture.stroke,0,1)
      a.control.pose(a.momentary||!a.on?travel:1-travel)
      // Check the moved contact patch as well. The last increment can only
      // latch while the pad is still touching the visible switch or handle.
      const endGap=fixturePad.distanceTo(a.control.point())
      if(gesture.stroke===1 && endGap<=.006){
        a.on=!a.on;a.onChange?.(a.on)
        gesture.applied=true;gesture.latchTime=gesture.time
        lastFixtureContact={id:a.id,on:a.on,hand:gesture.leftHand?'left':'right',contactTime:gesture.contactAt,
          changedTime:clock,firstGapMm:gesture.firstGap*1000,changeGapMm:endGap*1000,maxDrivenGapMm:gesture.maxGap*1000}
      }
    }
  }
  if(gesture && !gesture.a.control && !['item','put'].includes(gesture.a.kind) && !gesture.applied && gesture.time>=.52 && (!gesture.gripSide || actingPalm.distanceTo(reach)<.035)){
    const a=gesture.a
    let applied=true
    if(a.kind==='cup'){
      ari.getObjectSocket(cupPick,0,cupCenter,cupRotation)
      const near=cupCenter.distanceToSquared(cupPick.position)<.010**2
      const supported=sustainedSupport(gesture,cupPick.closure>.8 && near &&
        ari.hasGripSupport('tumbler',cupPick.position,sim.tumbler.quaternion,cupPick.sockets,cupPick.frame))
      applied=supported&&ari.state.cupReady&&cupPick.closure>.99&&sim.pickup(cupCenter,.010)
      if(applied){
        lastCupContact={socketMm:1000*cupCenter.distanceTo(cupPick.position),palmCm:100*pHand.distanceTo(cupPick.position),closure:cupPick.closure,supportBeforeLiftMs:1000*(gesture.time-gesture.padContactSince)};
        ari.state.hold=1;cupLatchRotation.copy(cupPick.rotation)
        sim.followHand(cupCenter,cupLatchRotation)
      }
    }else if(a.kind==='place'){applied=releaseAtSurface(a,dt)}
    else{a.on=!a.on;a.onChange?.(a.on)}
    if(applied){gesture.applied=true;gesture.latchTime=gesture.time}
  }
  if(gesture?.retreat && gesture.applied && !gesture.releasedAt && gesture.time-gesture.latchTime>=.25){
    const route=approachRoute(gesture.retreat)
    if(route)task={a:gesture.a,route,age:0,retreat:true}
    // Keep the last contact point while the arm withdraws and the feet step clear.
    gesture.releasedAt=gesture.time
  }else if(gesture?.releasedAt && gesture.time-gesture.releasedAt>=.30){
    gesture=null
  }else if(gesture?.gripSide && !gesture.applied && gesture.time>=1.3){
    ui.toast('Step closer to the door knob');gesture=null
  }else if(gesture?.a.control){
    const {a}=gesture
    if(gesture.applied && gesture.time-gesture.latchTime>=.36){
      if(a.momentary)a.control.pose(0)
      gesture=null
    }else if(!gesture.applied && gesture.time>=1.65){
      a.control.pose(a.momentary?0:Number(a.on));gesture=null;ui.toast('Step closer to the control')
    }
  }else if(gesture?.a.kind==='place'){
    if(gesture.applied && gesture.time-gesture.latchTime>=.42)gesture=null
    else if(!gesture.applied && gesture.time>=1.4){gesture=null;ui.toast('Step closer to the clear edge')}
  }else if(gesture?.a.kind==='item'||gesture?.a.kind==='put'){
    if(gesture.applied && gesture.time-gesture.latchTime>.60)gesture=null
    else if(!gesture.applied&&gesture.time>1.8){gesture=null;ui.toast('Step closer to the handle or edge')}
  }else if(gesture?.a.kind==='cup'){
    if(gesture.applied && gesture.time-gesture.latchTime>=.5)gesture=null
    else if(!gesture.applied && gesture.time>=1.30){gesture=null;ui.toast('Move to the open side of the tumbler')}
  }else if(!gesture?.gripSide && gesture?.time>=1.06)gesture=null
  const cup=sim.tumbler
  cupMesh.position.set(cup.x,cup.y,cup.z);cupMesh.quaternion.copy(cup.quaternion)
  ui.room(roomAt(xx,zz).name)
  candidate=!task && !gesture && !seat && sipTime===null && !handling.using ? nearest():null
  ui.prompt(seat&&!standingUp&&sipTime===null?'Stand up':candidate?label(candidate):'')
  const useLabel=sim.tumbler.held?'Drink':handling.props.held?.spec.use
  ui.drinkPrompt(Boolean(useLabel && !task && !gesture && sipTime===null && !handling.using && !handling.useIssue(p) && (!seat||seatAmount===1&&!standingUp)),useLabel)
}
// Try an offset shoulder angle when a wall or high chair blocks the requested view.
// The input heading stays fixed so movement remains predictable at a doorway.
function cameraClearance(heading,flat){
  cameraEnd.set(Math.sin(heading)*flat,Math.sin(pitch)*2.27+.18,Math.cos(heading)*flat).add(cameraAnchor)
  const hit=sim.castSegment(cameraAnchor,cameraEnd,.095)
  return Math.max(.025,cameraEnd.distanceTo(cameraAnchor)*hit-.045)
}
function thirdPersonClearance(dt){
  const flat=2.27*Math.cos(pitch)
  const preferred=cameraClearance(yaw,flat)
  if(preferred>=1.16 && Math.abs(cameraOffset)<.001){cameraOffset=0;return preferred}
  let target=0
  if(preferred<(Math.abs(cameraOffset)>.07?1.45:1.16)){
    let best=preferred
    for(const offset of shoulderAngles){
      const distance=cameraClearance(yaw+offset,flat)
      const score=Math.min(1.8,distance)-.16*Math.abs(offset)-.12*Math.abs(angleDiff(cameraOffset,offset))
      if(score>best){best=score;target=offset}
    }
  }
  cameraOffset+=angleDiff(cameraOffset,target)*(cameraFresh?1:1-Math.exp(-9*dt))
  let allowed=cameraClearance(yaw+cameraOffset,flat)
  // A very close wall can obstruct the entire interpolated arc. Move directly
  // to the verified clear shoulder before the camera can enter the character.
  if(allowed<.55 && target && cameraClearance(yaw+target,flat)>.95)cameraOffset=target
  allowed=cameraClearance(yaw+cameraOffset,flat)
  return allowed
}
function positionCamera(dt,inspectEyes=false){
  const pos=ari.root.position, sit=seatAmount
  camera.aspect=display.resize()
  const crouch=ari.state.crouch
  const anchorY=firstPerson?ari.state.eyeHeight:1.23-.20*sit-.46*crouch
  cameraAnchor.set(pos.x,pos.y+anchorY,pos.z)
  if(firstPerson){
    camera.position.copy(cameraAnchor)
    const lookPitch=pitch+.28*crouch
    cameraAim.set(-Math.sin(yaw)*Math.cos(lookPitch),-Math.sin(lookPitch),-Math.cos(yaw)*Math.cos(lookPitch)).add(cameraAnchor)
    camera.lookAt(cameraAim);camera.fov=67;camera.layers.set(0)
  }else{
    const allowed=thirdPersonClearance(dt)
    cameraDistance=cameraFresh?allowed:Math.min(allowed,damp(cameraDistance,allowed,9,dt))
    if(allowed>.95 && cameraDistance<.55)cameraDistance=.55
    const nearHead=cameraDistance<.49
    if(nearHead){
      // Crossing a doorway with a wall behind the camera uses Ari's eye line.
      armAnchor.set(pos.x,pos.y+ari.state.eyeHeight-.045,pos.z)
      camera.position.copy(armAnchor)
      cameraAim.set(-Math.sin(yaw),-.08-Math.sin(pitch)*.45,-Math.cos(yaw)).add(armAnchor)
      camera.layers.set(0);camera.fov=64;camera.lookAt(cameraAim)
    }else{
      camera.position.copy(cameraEnd).sub(cameraAnchor).normalize().multiplyScalar(cameraDistance).add(cameraAnchor)
      cameraAim.copy(cameraAnchor);cameraAim.y-=.08
      camera.lookAt(cameraAim);camera.layers.enable(1);camera.fov=56
    }
  }
  if(inspectEyes){
    // Keep both eyes framed even when furniture shortens the available view.
    ari.getEyePosition(cameraAim);cameraAim.y-=.004
    const distance=.47/Math.min(1,camera.aspect/.65)
    cameraEnd.set(0,0,distance).applyQuaternion(ari.root.quaternion).add(cameraAim)
    const clear=sim.castSegment(cameraAim,cameraEnd,.055)
    if(clear*distance>.22){
      camera.position.lerpVectors(cameraAim,cameraEnd,clear)
      camera.lookAt(cameraAim);camera.layers.enable(1)
      camera.fov=T.MathUtils.radToDeg(2*Math.atan(Math.tan(T.MathUtils.degToRad(12))/clear))
    }
  }
  camera.updateProjectionMatrix();cameraFresh=false
}
let observeRenderedPose;
function frame(now){
  requestAnimationFrame(frame)
  const dt=clamp((now-(last||now))*.001,0,.25);last=now
  const pad=padInput(dt)
  if(state!=='playing')return
  // Sustained slow frames reduce fill rate on high-density and integrated displays.
  slowTime=dt>1/40?slowTime+dt:Math.max(0,slowTime-dt*.65)
  fastTime=dt<1/55?fastTime+dt:0
  if(slowTime>2.8 && pixelScale>.76){pixelScale=Math.max(.76,pixelScale-.15);display.setScale?.(pixelScale);slowTime=0}
  if(fastTime>12 && pixelScale<Math.min(1.35,window.devicePixelRatio||1)){
    pixelScale=Math.min(1.35,window.devicePixelRatio||1,pixelScale+.1);display.setScale?.(pixelScale);fastTime=0
  }
  const steps=Math.max(1,Math.ceil(dt*30-1e-8)),step=dt/steps
  for(let i=0;i<steps;i++){
    clock+=step
    for(const fn of updates)fn(step,clock)
    move(step,pad)
  }
  positionCamera(dt,keys.has('KeyV')||pad.inspectEyes);floorReflection.before(renderer,camera,now);display.render(scene,camera)
  // Even after a foreground stall, show the loaded forward lean before the hips leave the seat.
  if(standingUp && prepareRise && seatAmount===1 && riseTime>=.14)riseLeanShown=true
  observeRenderedPose?.()
}
async function boot(){
  display=createRenderer(canvas);renderer=display.renderer;kit=createKit(T)
  sim=new ApartmentSimulation(spawn)
  const ctx={THREE:T,kit,scene,simulation:sim,updates,
    solid:(id,x,y,z,w,h,d)=>sim.addBox({id,x,y,z,w,h,d}),
    action:a=>{a.on=Boolean(a.initial);actions.push(a)}}
  buildApartment(ctx);buildLiving(ctx);buildWetrooms(ctx)
  supports.push(...actions.filter(a=>a.support))
  for(const b of sim.boxes)if(!b.id.startsWith('wall-')&&!b.id.endsWith('-door')&&!b.id.endsWith('glazing')&&b.id!=='entry-closed')ignoreFurniture.push(b.id)
  handling=createHandling(sim,scene,kit)
  bakeIndirect(scene,sim,T)
  floorReflection=createFloorReflection(T,scene,kit.tile(0xe5d7bf,.60))
  lightApartment(scene);batchRoomMeshes(scene)
  sim.spawnTumbler(tumblerSpawn)
  for(const place of cupPlaces){
    const support=sim.boxes.find(b=>b.id===place.support)
    if(support)place.target={x:place.x,y:support.y+support.h/2+sim.tumbler.height/2,z:place.z}
  }
  const profile=[[.001,-.058],[.030,-.058],[.031,-.055],[.037,.052],[.038,.056],[.038,.059],[.036,.059],[.035,.054],[.029,-.051],[.001,-.051]]
  const cupGeo=new T.LatheGeometry(profile.map(([r,y])=>new T.Vector2(r,y)),44)
  cupMesh=new T.Mesh(cupGeo,kit.m.steel);cupMesh.name='Steel water tumbler';cupMesh.castShadow=cupMesh.receiveShadow=true;scene.add(cupMesh);cupMesh.position.copy(tumblerSpawn)
  ari=await createAri()
  if(state==='lost')return
  scene.add(ari.root);ari.root.traverse(o=>{if(o.isMesh)o.layers.set(1)})
  ari.root.position.set(spawn.x,0,spawn.z);ari.root.rotation.y=bodyYaw
  // Both body and room participate in shadows even when viewing through Ari's eyes.
  scene.traverse(o=>{if(o.isLight&&o.shadow)o.shadow.camera.layers.enable(1)})
  camera.layers.enable(1);positionCamera(0)
  if(renderer.compileAsync)await renderer.compileAsync(scene,camera)
  if(state==='lost')return
  display.render(scene,camera)
  state='ready';ui.ready();requestAnimationFrame(frame)
  if(new URLSearchParams(location.search).has('qa') || document.documentElement?.hasAttribute('data-qa-runner')){
    const joints=new Map(ari.root.getObjectByName('Skin').skeleton.bones.map(b=>[b.name.replace(/^mixamorig:?/,''),b]))
    const pos=new T.Vector3()
    const joint=name=>joints.get(name).getWorldPosition(pos).toArray()
    const faceMesh=ari.root.getObjectByName('Skin')
    const sections=fingerSections(faceMesh),wristSections=wristRings(faceMesh)
    const riseHips=new T.Vector3(),riseNeck=new T.Vector3();
    const blinkCycle={closed:-1,reopened:-1,peak:0};
    observeRenderedPose=()=>{
      if(standingUp && prepareRise && seatAmount===1 && riseMeasurement){
        joints.get('Hips').getWorldPosition(riseHips);joints.get('Neck').getWorldPosition(riseNeck).sub(riseHips);
        const pitch=Math.atan2(riseNeck.x*Math.sin(bodyYaw)+riseNeck.z*Math.cos(bodyYaw),riseNeck.y)*180/Math.PI;
        riseMeasurement.samples++;
        riseMeasurement.maxPitch=Math.max(riseMeasurement.maxPitch,pitch);
        riseMeasurement.minHipY=Math.min(riseMeasurement.minHipY,riseHips.y);
        riseMeasurement.maxHipY=Math.max(riseMeasurement.maxHipY,riseHips.y);
      }
      const amount=faceMesh.morphTargetInfluences[faceMesh.morphTargetDictionary.Blink];
      if(amount>.93){
        if(blinkCycle.closed<=blinkCycle.reopened){blinkCycle.closed=clock;blinkCycle.peak=amount;}
        blinkCycle.peak=Math.max(blinkCycle.peak,amount);
      }else if(amount<.025&&blinkCycle.closed>blinkCycle.reopened)blinkCycle.reopened=clock;
    };
    // Thesis p. 21 mass shares with geometric segment midpoints. This
    // body-only estimate is a pose diagnostic and excludes carried objects.
    const massSegments=[['Head',null,.0694],['Hips','Neck',.4346]]
    for(const side of ['Right','Left'])for(const [from,to,share] of [
      ['Arm','ForeArm',.0271],['ForeArm','Hand',.0162],['Hand','HandMiddle3',.0061],
      ['UpLeg','Leg',.1416],['Leg','Foot',.0433],['Foot','ToeBase',.0137]
    ])massSegments.push([side+from,side+to,share])
    const vertices=faceMesh.geometry.attributes.position
    let crown=0
    for(let i=1;i<vertices.count;i++)if(vertices.getY(i)>vertices.getY(crown))crown=i
    const centre=new T.Vector3(),distal=new T.Vector3()
    function estimatedBodyCenter(){
      centre.set(0,0,0)
      for(const [from,to,share] of massSegments){
        joints.get(from).getWorldPosition(pos)
        if(to)joints.get(to).getWorldPosition(distal)
        else faceMesh.getVertexPosition(crown,distal).applyMatrix4(faceMesh.matrixWorld)
        centre.addScaledVector(pos.lerp(distal,.5),share)
      }
      return centre.toArray()
    }
    // Bind-space plantar landmarks on the purchased skin. Measure its
    // deformed vertices against the actual collider below each world point.
    function soles(){
      return [[13984,13618,14384],[15281,14912,15680]].map(indices=>indices.map(index=>{
        faceMesh.getVertexPosition(index,pos).applyMatrix4(faceMesh.matrixWorld)
        return {point:pos.toArray(),floor:floorAt(pos.x,pos.z)}
      }))
    }
    function heldPose(){
      const o=handling.props.held;if(!o)return null;
      const wrists=measureWristRings(faceMesh,wristSections);
      const sides=o.sockets.map((_,i)=>i?'Left':'Right');
      const arms=sides.map(side=>{const {wristAngle,wrist,shoulder}=handGeometry(faceMesh,side);
        const forward=(wrist[0]-shoulder[0])*Math.sin(bodyYaw)+(wrist[2]-shoulder[2])*Math.cos(bodyYaw);
        return {angle:wristAngle,forwardMm:Math.round(forward*1000),sections:wrists.filter(s=>s.name.startsWith(side))};});
      const centre=o.mesh.position.clone(),q=o.mesh.quaternion;
      const tip=new T.Vector3(0,0,1).applyQuaternion(q);
      const target=handling.screen.clone().sub(centre).normalize();
      const bowl=new T.Vector3(0,0,.112).applyQuaternion(q).add(centre).sub(handling.pot);
      return {id:o.id,arms,time:handling.useTime,position:centre.toArray(),aimDeg:T.MathUtils.radToDeg(tip.angleTo(target)),
        faceUp:new T.Vector3(0,1,0).applyQuaternion(q).y,bowl:bowl.toArray()};
    }
    window.apartmentQA={lipContact:()=>{
        faceMesh.getVertexPosition(faceMesh.userData.anatomy.lowerLip,pos).applyMatrix4(faceMesh.matrixWorld)
        cupMesh.worldToLocal(pos)
        return 1000*Math.hypot(pos.y-.059,Math.hypot(pos.x,pos.z)-.038)
      },attention:()=>({target:attendedId,yaw:ari.state.lookYaw,pitch:ari.state.lookPitch,reach:ari.state.reach}),
      resources:()=>({simulationTime:clock,physicsTicks:sim.world.stepnumber,physicsBodies:sim.world.bodies.length,
        householdProps:handling.props.entries.size,geometries:renderer.info.memory?.geometries??null,
        textures:renderer.info.memory?.textures??null,programs:renderer.info.programs?.length??null,
        pixelScale,sceneChildren:scene.children.length}),
      joints:ari.measureJoints,interaction:()=>gesture?{id:gesture.a.id,kind:gesture.a.kind,time:gesture.time,contact:gesture.applied,stroke:gesture.stroke??0,target:reach.toArray()}:null,soles,estimatedBodyCenter,fixtureContact:()=>lastFixtureContact,fixtureReach:()=>gesture?.a.control?{
      id:gesture.a.id,time:gesture.time,pad:ari.getIndexPad(pos,gesture.leftHand).toArray(),target:gesture.a.control.point().toArray(),
      stroke:gesture.stroke??0,applied:gesture.applied}:null,heldPose,setDownGaps:id=>handling.props.entries.get(id)?.setDownGapsMm,blinkCycle:()=>({...blinkCycle}),itemSupport:id=>{
      const body=handling.props.entries.get(id).body;
      const supported=sim.world.contacts.some(c=>(c.bi===body&&c.ni.y<-.3)||(c.bj===body&&c.ni.y>.3));
      return {supported,asleep:body.sleepState===2,speed:body.velocity.length(),height:body.position.y,position:body.position.toArray()};
    },itemReach:()=>{
      const o=handling.props.held||gesture?.a.item;if(!o)return null;
      return {id:o.id,time:gesture?.time,closure:handling.grip.closure,pickupGapsMm:o.pickupGapsMm,supportBeforeLiftMs:o.supportBeforeLiftMs,range:o.sockets.map((_,i)=>{
        const hand=ari.getObjectSocket(handling.grip,i,new T.Vector3(),new T.Quaternion()),goal=handling.props.socket(o,i,new T.Vector3());
        return {p:hand.toArray(),goal:goal.toArray(),mm:1000*hand.distanceTo(goal),clear:sim.castSegment(hand,goal,0,{filter:'blocksProps'})};
      })};
    },fingerWidths:()=>measureFingerSections(faceMesh,sections),surfaceTravel:id=>supports.find(a=>a.id===id)?.support.surfaceTravel(),
    itemContact:()=>handling.props.held?measureHouseholdGrip(faceMesh,handling.props.held):[],tumblerContact:()=>measureTumblerGrip(faceMesh,cupMesh.position,cupMesh.quaternion),pose:()=>({
      time:clock,phase:ari.state.phase,yaw:bodyYaw,speed:sim.player.speed,seat:seat?.id,seatAmount,seatFootwork,held:sim.tumbler.held,
      blink:faceMesh.morphTargetInfluences[faceMesh.morphTargetDictionary.Blink],
      eyes:ari.getEyePosition(pos).toArray(),
      root:ari.root.position.toArray(),hips:joint('Hips'),neck:joint('Neck'),feet:[joint('RightFoot'),joint('LeftFoot')],
      leftKnee:joint('LeftLeg'),leftThigh:joint('LeftUpLeg'),palms:[ari.getHandPosition(pos).toArray(),ari.getHandPosition(pos,true).toArray()],
      riseMeasurement,cupContact:lastCupContact,cup:[sim.tumbler.x,sim.tumbler.y,sim.tumbler.z]
    }),snapshot:()=>({state,room:roomAt(sim.player.x,sim.player.z).id,player:{...sim.player},camera:camera.position.toArray(),ariVisible:camera.layers.isEnabled(1),
      item:handling.props.held?.id,usingItem:handling.using,items:Object.fromEntries([...handling.props.entries].map(([id,o])=>[id,o.mesh.position.toArray()])),seat:seat?.id,seatAmount,support:Object.fromEntries(supports.map(a=>[a.id,{compression:a.support.compression,recline:a.support.recline,backDepth:a.support.backDepth}])),action:candidate?.id,busy:Boolean(task||gesture||standingUp),held:sim.tumbler.held,sip:sipAmount,sipping:sipTime!==null,bones:ari.root.getObjectByName('Skin').skeleton.bones.length,
      renderCalls:renderer.info.render.calls,actions:Object.fromEntries(actions.map(a=>[a.id,a.on])),tumblerHeight:sim.tumbler.y})}
  }
}
boot().catch(err=>{
  if(state==='lost')return
  console.error(err);state='failed'
  ui.fail('The 3D apartment could not start. Open the game in a browser with WebGL enabled. '+(err?.message||''))
})
