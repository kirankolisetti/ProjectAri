import * as T from '../vendor/three.module.js';

const clamp = T.MathUtils.clamp;
const smooth = T.MathUtils.smoothstep;
const up = new T.Vector3(0,1,0);

// A regularly sampled top is necessary for a depression in the middle of a cushion.
export function upholsteryGeometry(width,height,depth,roundness) {
  const g = new T.BoxGeometry(2,2,2,26,12,28);
  const p = g.attributes.position;
  for(let i=0;i<p.count;i++){
    const x=p.getX(i), y=p.getY(i), z=p.getZ(i);
    const radius = (Math.abs(x)**roundness+Math.abs(y)**roundness+Math.abs(z)**roundness)**(1/roundness);
    p.setXYZ(i,x*width/(2*radius),y*height/(2*radius),z*depth/(2*radius));
  }
  g.clearGroups();g.computeVertexNormals();
  return g;
}

// Endpoints are object-specific animation calibrations. The moving load patch is
// in world metres and is shared by upholstery, pelvis support and loose props.
export function createSeatSupport(kind) {
  const sofa=kind==='sofa';
  const depth=sofa?.057:.039, sign=sofa?1:-1, centerZ=sofa?2.69:1.88;
  const settledX=sofa?.697:6.355;
  const pieces=[],colliders=[];
  let load=0, rate=0, back=0, backRate=0, previousLoad=-1, previousBack=-1;
  const point=new T.Vector3(), direction=new T.Vector3(), rot=new T.Quaternion();
  function footprint(x,z,early) {
    const forward=(x-settledX)*sign-(early?.115:0), lateral=z-centerZ;
    // Two posterior bearing areas broaden into a shallower thigh impression.
    const side=Math.max(0,Math.abs(Math.abs(lateral)-.082)-.042)/.123;
    const radial=Math.max(0,Math.abs(forward)-.055)/(forward>0?.173:.153);
    // On the sofa the relaxed thighs fan apart toward the front cushion seam.
    const thighSide=(Math.abs(lateral)-.14)/.12;
    const thigh=sofa?.55*Math.exp(-((forward-.218)**2/.008+thighSide**2)):0;
    return Math.exp(-.64*(side**2+radial**2))+thigh;
  }
  function pressureAt(x,z) { return depth*load*T.MathUtils.lerp(footprint(x,z,true),footprint(x,z,false),back); }
  function bind(mesh,type='top') {
    mesh.userData.dynamic=true;
    mesh.updateWorldMatrix(true,false);
    const geometry=mesh.geometry, p=geometry.attributes.position;
    const start=p.array.slice(), early=new Float32Array(p.count), settled=new Float32Array(p.count);
    mesh.getWorldQuaternion(rot).invert();
    direction.copy(type==='back'?new T.Vector3(-1,0,0):up).applyQuaternion(rot);
    for(let i=0;i<p.count;i++){
      point.fromBufferAttribute(p,i).applyMatrix4(mesh.matrixWorld);
      if(type==='back'){
        const h=(point.y-.795)/.225, side=(point.z-centerZ)/.185;
        early[i]=settled[i]=Math.exp(-.65*(h*h+side*side))*smooth(point.x,.30,.41);
      }else{
        const surface=smooth(point.y,sofa?.31:.33,sofa?.465:.545);
        early[i]=footprint(point.x,point.z,true)*surface;
        settled[i]=footprint(point.x,point.z,false)*surface;
      }
    }
    p.setUsage(T.DynamicDrawUsage);
    pieces.push({geometry,p,start,early,settled,type,direction:direction.clone()});
  }
  function addCollider(box,restTop) { colliders.push({box,restTop}); }
  function spring(value,velocity,target,frequency,dt) {
    const error=value-target, impulse=velocity+frequency*error, decay=Math.exp(-frequency*dt);
    return [target+(error+impulse*dt)*decay,(velocity-frequency*impulse*dt)*decay];
  }
  function advance(dt,seated,rise=0) {
    const target=smooth(seated,.65,.98);
    [load,rate]=spring(load,rate,target,target>load?13:7,dt);
    const backTarget=smooth(seated,.83,1)*(1-rise);
    [back,backRate]=spring(back,backRate,backTarget,backTarget>back?7:13,dt);
    load=clamp(load,0,1);back=clamp(back,0,1);
    if(Math.abs(load-previousLoad)+Math.abs(back-previousBack)<.0003)return;
    previousLoad=load;previousBack=back;
    for(const part of pieces){
      const {p,start,early,settled,direction:d}=part;
      const shift=part.type==='back'?.024*back*load:-depth*load;
      for(let i=0;i<p.count;i++){
        const amount=shift*(early[i]+(settled[i]-early[i])*back);
        p.setXYZ(i,start[3*i]+d.x*amount,start[3*i+1]+d.y*amount,start[3*i+2]+d.z*amount);
      }
      p.needsUpdate=true;part.geometry.computeVertexNormals();
    }
    for(const {box,restTop} of colliders)box.y=restTop-box.h/2-pressureAt(box.x,box.z);
  }
  // Read the actual vertex buffers on demand so tests also catch a lost mesh binding.
  function surfaceTravel() {
    const result={top:0,back:0};
    for(const {start,p,type} of pieces)for(let i=0;i<p.count;i++){
      const distance=Math.hypot(p.getX(i)-start[3*i],p.getY(i)-start[3*i+1],p.getZ(i)-start[3*i+2]);
      result[type]=Math.max(result[type],distance);
    }
    return result;
  }
  function reset(){load=rate=back=backRate=0;previousLoad=-1;advance(0,0);}
  return {bind,addCollider,advance,reset,pressureAt,surfaceTravel,get compression(){return depth*load;},
    get recline(){return sofa?back:0;},get backDepth(){return sofa?.024*back*load:0;}};
}
