import * as T from 'three';

// The front of the trouser thigh in bind pose becomes the upper surface when seated.
// Cache its triangles once and skin those vertices only while this hand is settling.
export function createLapSupport(trousers, skin, hip, knee, side, palmAxis) {
  const geo=trousers.geometry, vertices=new Map(), triangles=[];
  const a=new T.Vector3(), b=new T.Vector3(), c=new T.Vector3();
  const along=knee.clone().sub(hip), relative=new T.Vector3();
  const span=along.lengthSq(), center=new T.Vector3();
  for(let i=0;i<geo.index.count;i+=3){
    const ids=[geo.index.getX(i),geo.index.getX(i+1),geo.index.getX(i+2)];
    a.fromBufferAttribute(geo.attributes.position,ids[0]);
    b.fromBufferAttribute(geo.attributes.position,ids[1]);
    c.fromBufferAttribute(geo.attributes.position,ids[2]);
    center.copy(a).add(b).add(c).multiplyScalar(1/3);
    const u=relative.subVectors(center,hip).dot(along)/span;
    if(center.x*side<.018||u<.14||u>1.10||center.z<hip.z+u*along.z-.025)continue;
    triangles.push(ids.map(id=>{
      if(!vertices.has(id))vertices.set(id,new T.Vector3());
      return vertices.get(id);
    }));
  }
  const localToActor=new T.Matrix4(),hit=new T.Vector3(),origin=new T.Vector3();
  const ray=new T.Ray(origin,new T.Vector3(0,-1,0));
  function height(x,z){
    origin.set(x,1.65,z);
    let top=-Infinity;
    for(const [a,b,c] of triangles){
      if(ray.intersectTriangle(a,b,c,false,hit))top=Math.max(top,hit.y);
    }
    return top;
  }
  const candidates=new Map(),skinAttr=skin.geometry.attributes,sideName=side<0?'RightHand':'LeftHand';
  const names=skin.skeleton.bones.map(b=>b.name.replace(/^mixamorig:?/,''));
  // Sample the palmar surface in longitudinal bands, including the fingertips.
  for(let i=0;i<skinAttr.position.count;i++){
    const part=names[skinAttr.skinIndex.getX(i)];
    if(!part.startsWith(sideName)||part.includes('Thumb'))continue;
    a.fromBufferAttribute(skinAttr.position,i);
    const band=part+'/'+Math.floor(a.y/.009);
    const depth=a.dot(palmAxis);
    if(!candidates.has(band)||depth>candidates.get(band).depth)candidates.set(band,{i,depth,palm:part===sideName});
  }
  const pads=Array.from(candidates.values());
  function gap(actorInverse){
    let palm=Infinity,fingers=Infinity;
    skin.updateMatrixWorld(true);
    localToActor.multiplyMatrices(actorInverse,skin.matrixWorld);
    for(const sample of pads){
      skin.getVertexPosition(sample.i,c).applyMatrix4(localToActor);
      const surface=height(c.x,c.z);
      if(sample.palm)palm=Math.min(palm,c.y-surface);
      else fingers=Math.min(fingers,c.y-surface);
    }
    return {palm,fingers};
  }
  function fit(wrist,direction,actorInverse){
    trousers.updateWorldMatrix(true,false);trousers.updateMatrixWorld(true);
    localToActor.multiplyMatrices(actorInverse,trousers.matrixWorld);
    for(const [i,v] of vertices)trousers.getVertexPosition(i,v).applyMatrix4(localToActor);
    const u=.035,v=.123;
    const near=height(wrist.x+direction.x*u,wrist.z+direction.z*u);
    const far=height(wrist.x+direction.x*v,wrist.z+direction.z*v);
    if(!Number.isFinite(near)||!Number.isFinite(far))return;
    const slope=T.MathUtils.clamp((far-near)/(v-u),-.7,.55);
    wrist.y=near-slope*u+.041;
    direction.y=slope;direction.normalize();
  }
  return {fit,gap};
}
