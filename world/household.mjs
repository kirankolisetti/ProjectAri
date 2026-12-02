import * as T from 'three';
import {Body, Box, Cylinder, Vec3, Quaternion} from '../vendor/cannon-es.mjs';

const alongHandle=[Math.SQRT1_2,0,0,Math.SQRT1_2], flat=[.5,.5,.5,.5], upright=[0,0,0,1];
// Positions and dimensions in metres, masses in kg. Sockets mark the hand contact,
// not the object's centre of mass. Grip-frame +Y runs across the four knuckles.
export const household = {
  remote:{name:'TV remote',grasp:'remote',mass:.11,home:[2.249,.437,2.24],yaw:Math.PI,size:[.046,.018,.152],sockets:[[0,0,0]],frame:flat,carry:[-.20,.99,.30],use:'Press TV power'},
  bucket:{name:'bath bucket',grasp:'bucket',mass:.52,home:[8.93,.210,5.20],size:[.29,.255,.29],sockets:[[0,.216,0]],frame:alongHandle,carry:[-.408,.56,.085],use:''},
  ladle:{name:'serving ladle',grasp:'ladle',mass:.14,home:[1.17,.929,9.46],size:[.083,.048,.30],sockets:[[0,.003,-.066]],frame:alongHandle,carry:[-.22,1.02,.32],use:'Stir'},
  bottle:{name:'water bottle',grasp:'bottle',mass:.68,home:[4.395,1.028,7.33],size:[.058,.249,.058],sockets:[[0,-.012,0]],frame:upright,carry:[-.224,1.03,.27],use:'Inspect bottle'},
  book:{name:'paperback',grasp:'book',mass:.24,home:[4.508,.530,1.99],size:[.104,.021,.168],sockets:[[0,0,0]],frame:flat,carry:[-.19,1.01,.24],use:'Read cover'},
  box:{name:'packed moving box',grasp:'case',mass:7.5,home:[7.72,.147,3.50],size:[.338,.286,.272],sockets:[[-.216,.094,0],[.216,.094,0]],frame:alongHandle,carry:[0,.89,.29],use:''},
  case:{name:'closed prop case',grasp:'case',mass:1.35,home:[8.40,.121,1.35],size:[.095,.236,.320],sockets:[[0,.170,0]],frame:alongHandle,carry:[-.30,.61,.08],use:''}
};
const requestedRotation=new T.Quaternion();
const local=new T.Vector3(), offset=new T.Vector3(), desired=new T.Vector3();
const arcQuat=new Quaternion();arcQuat.setFromAxisAngle(new Vec3(1,0,0),Math.PI/2);

function decorate(id,g,k) {
  const {box,cyl,rod,ellipsoid,m,mat}=k;
  const rubber=mat(0x272c2b,.72),paper=mat(0xe6dcc4,.95);
  if(id==='remote'){
    box(g,'Remote housing',0,0,0,.046,.018,.152,rubber,.006);
    for(let row=0;row<6;row++)for(let col=-1;col<=1;col++)
      cyl(g,'Rubber key',col*.011,.0097,(row-2)*.016,.0033,.0036,.0018,m.black,12);
    cyl(g,'Power button',-.010,.0097,.060,.004,.004,.002,mat(0xb95146),16);
  }else if(id==='book'){
    box(g,'Cream cut pages',0,0,0,.101,.018,.165,paper,.002);
    const cloth=mat(0x345d56,.85);
    for(const s of [-1,1])box(g,'Clothbound cover',0,s*.0098,0,.104,.0015,.168,cloth,.0006);
    box(g,'Spine',-.051,0,0,.002,.021,.168,cloth,.0008);
    for(let i=0;i<3;i++)box(g,'Gilt cover rule',0,.0107,.027+i*.006,.064-i*.013,.0007,.0016,m.brass);
  }else if(id==='bottle'){
    const profile=[[0,-.124],[.025,-.124],[.029,-.113],[.029,.064],[.028,.077],[.016,.094],[.014,.109],[.013,.116],[0,.116]];
    const body=new T.Mesh(new T.LatheGeometry(profile.map(([r,y])=>new T.Vector2(r,y)),36),mat(0x548988,.30,.43));
    body.name='Brushed teal water bottle';g.add(body);
    cyl(g,'Cap',0,.117,0,.017,.017,.015,m.steel);
    for(const y of [-.102,.061])cyl(g,'Spun band',0,y,0,.0294,.0294,.002,m.steel);
  }else if(id==='ladle'){
    rod(g,'Beech handle',[0,.003,-.141],[0,.003,.008],.007,m.oak);
    rod(g,'Stainless stem',[0,.003,0],[0,.001,.089],.004,m.steel);
    const profile=[[.001,-.022],[.015,-.020],[.029,-.010],[.039,.004],[.041,.013],[.039,.013],[.036,.004],[.027,-.008],[.014,-.017],[.001,-.019]];
    const bowl=new T.Mesh(new T.LatheGeometry(profile.map(([r,y])=>new T.Vector2(r,y)),28),m.steel);
    bowl.name='Open ladle bowl';bowl.position.z=.112;g.add(bowl);
  }else if(id==='bucket'){
    const plastic=mat(0x8d9d98,.46);
    const profile=[[.001,-.127],[.110,-.127],[.143,.111],[.147,.121],[.147,.127],[.140,.127],[.137,.118],[.104,-.117],[.001,-.117]];
    const tub=new T.Mesh(new T.LatheGeometry(profile.map(([r,y])=>new T.Vector2(r,y)),40),plastic);
    tub.name='Moulded bucket';g.add(tub);
    const pink=mat(0xd99595,.44),dipper=k.group(g,'Clipped bath mug',.115,.053,.052);
    dipper.rotation.z=-.42;
    const mug=[[.001,0],[.044,0],[.057,.094],[.054,.098],[.051,.092],[.041,.008],[.001,.008]];
    dipper.add(new T.Mesh(new T.LatheGeometry(mug.map(([r,y])=>new T.Vector2(r,y)),28),pink));
    rod(dipper,'Mug hook',[-.051,.084,0],[-.078,.095,0],.005,pink);
    rod(dipper,'Mug hook',[-.078,.095,0],[-.078,.059,0],.005,pink);
    for(const s of [-1,1])rod(g,'Handle arm',[0,.088,s*.141],[0,.216,s*.070],.006,m.steel);
    rod(g,'Bucket grip',[0,.216,-.071],[0,.216,.071],.010,rubber);
  }else if(id==='box'){
    const kraft=mat(0xad8052,.94);
    box(g,'Corrugated carton',0,0,0,.338,.286,.272,kraft,.005);
    box(g,'Packing tape',0,.1435,0,.048,.0015,.272,mat(0xbc9867,.63));
    for(const s of [-1,1]){
      for(const end of [-1,1])rod(g,'Reinforced handle eye',[s*.168,.050,end*.087],[s*.216,.094,end*.073],.010,rubber);
      rod(g,'Side handle',[s*.216,.094,-.074],[s*.216,.094,.074],.012,rubber);
    }
  }else{
    box(g,'Closed equipment case',0,0,0,.095,.236,.32,mat(0x464e4b,.69),.013);
    for(const z of [-.096,.096]){
      box(g,'Luggage catch',.049,.068,z,.004,.032,.018,m.steel,.002);
      rod(g,'Handle mounting',[0,.115,z],[0,.170,z*.72],.009,rubber);
    }
    rod(g,'Case grip',[0,.170,-.072],[0,.170,.072],.012,rubber);
  }
  g.traverse(n=>{if(n.isMesh)n.castShadow=n.receiveShadow=true;});
}

export function createHousehold(sim,scene,kit) {
  const entries=new Map();
  let held=null;
  for(const [id,spec] of Object.entries(household)){
    const mesh=kit.group(scene,spec.name);mesh.userData.dynamic=true;decorate(id,mesh,kit);
    const body=new Body({mass:spec.mass,collisionFilterGroup:4,collisionFilterMask:7,
      linearDamping:id==='bucket'?.19:.12,angularDamping:id==='bucket'?.43:.27,sleepSpeedLimit:.17,sleepTimeLimit:.5});
    const [w,h,d]=spec.size;
    if(id==='bucket'||id==='bottle')body.addShape(new Cylinder(w/2,id==='bucket'?.110:w/2,h,20));
    else if(id==='ladle'){
      body.addShape(new Box(new Vec3(.039,.017,.038)),new Vec3(0,-.004,.112));
      body.addShape(new Cylinder(.007,.007,.236,12),new Vec3(0,.003,-.035),arcQuat);
    }else body.addShape(new Box(new Vec3(w/2,h/2,d/2)));
    if(['bucket','case','box'].includes(id))for(const socket of spec.sockets)
      body.addShape(new Cylinder(id==='bucket'?.010:.012,id==='bucket'?.010:.012,.146,12),new Vec3(...socket),arcQuat);
    const blocker=['box','bucket','case'].includes(id)?sim.addBox({id:'loose-'+id,
      x:spec.home[0],y:spec.home[1],z:spec.home[2],w,h,d,blocksCamera:false,blocksProps:false}):null;
    entries.set(id,{id,spec,body,mesh,blocker,powerButton:mesh.getObjectByName('Power button'),home:new T.Vector3(...spec.home),rot:new T.Quaternion(),sockets:spec.sockets.map(a=>new T.Vector3(...a))});
  }
  function sync(){
    for(const o of entries.values()){
      const {mesh,body,blocker}=o;mesh.position.copy(body.position);mesh.quaternion.copy(body.quaternion);
      if(blocker){
        blocker.enabled=o!==held;
        if(blocker.enabled){
          if(body.aabbNeedsUpdate)body.updateAABB();
          const {lowerBound:lo,upperBound:hi}=body.aabb;
          blocker.x=(lo.x+hi.x)/2;blocker.y=(lo.y+hi.y)/2;blocker.z=(lo.z+hi.z)/2;
          blocker.w=hi.x-lo.x;blocker.h=hi.y-lo.y;blocker.d=hi.z-lo.z;blocker.yaw=0;
        }
      }
    }
  }
  function reset(){
    held=null;
    for(const o of entries.values()){
      o.pickupGapsMm=[];
      if(o.powerButton)o.powerButton.position.y=.0097;
      if(o.body.world!==sim.world)sim.world.addBody(o.body);
      o.body.position.copy(o.home);o.body.quaternion.setFromEuler(0,o.spec.yaw||0,0);o.body.velocity.setZero();o.body.angularVelocity.setZero();o.body.aabbNeedsUpdate=true;o.body.wakeUp();
    }
    sync();
  }
  function socket(o,index,out){return out.copy(o.sockets[index]).applyQuaternion(o.mesh.quaternion).add(o.mesh.position);}
  function take(o,points){
    if(held||sim.tumbler?.held||points.length!==o.sockets.length)return false;
    const gaps=[];
    for(let i=0;i<points.length;i++){
      socket(o,i,local);
      const distance=local.distanceTo(points[i]);
      if(distance>.008||sim.castSegment(points[i],local,0,{filter:'blocksProps'})<.98)return false;
      gaps.push(1000*distance);
    }
    o.pickupGapsMm=gaps;
    sim.world.removeBody(o.body);o.body.velocity.setZero();o.body.angularVelocity.setZero();held=o;if(o.blocker)o.blocker.enabled=false;return true;
  }
  function follow(position,rotation){
    if(!held)return;
    held.body.position.copy(position);held.body.quaternion.copy(rotation);
    held.mesh.position.copy(position);held.mesh.quaternion.copy(rotation);
  }
  // Sweep the full oriented prop against the apartment. Retain the last feasible
  // centre when a door jamb or wall would intersect the rim or the far carton corner.
  const from=new T.Vector3(),to=new T.Vector3();
  function constrain(o,position,rotation){
    if(!held)return position;
    const [w,h,d]=o.spec.size;
    requestedRotation.copy(rotation);
    let fraction=1;
    for(const x of [-1,1])for(const y of [-1,1])for(const z of [-1,1]){
      offset.set(x*w*.5,y*h*.5,z*d*.5);
      from.copy(offset).applyQuaternion(o.mesh.quaternion).add(o.mesh.position);
      to.copy(offset).applyQuaternion(rotation).add(position);
      if(from.distanceToSquared(to)<1e-9)continue;
      // Corners resting on the counter are free to move up and away.
      from.y+=.003;to.y+=.003;
      fraction=Math.min(fraction,sim.castSegment(from,to,0,{filter:'blocksProps'}));
    }
    if(fraction<1){
      desired.copy(o.mesh.position).lerp(position,Math.max(0,fraction-.003));
      position.copy(desired);rotation.copy(o.mesh.quaternion).slerp(requestedRotation,fraction);
    }
    return position;
  }
  function release({vx=0,vz=0}={}){
    if(!held)return;
    const o=held;held=null;
    o.body.velocity.set(Number.isFinite(vx)?vx*.82:0,0,Number.isFinite(vz)?vz*.82:0);o.body.angularVelocity.setZero();
    sim.world.addBody(o.body);o.body.aabbNeedsUpdate=true;o.body.wakeUp();
  }
  reset();sim.looseHousehold=true;
  return {entries,reset,sync,take,follow,release,socket,constrain,get held(){return held;}};
}
