// Compare the posed, visible garments with triangles on the loaded cushions.
import * as T from '../vendor/three.module.js';
export function seatContact(scene,actor,id){
  const sofa=id==='sofa', tops=[],backs=[], pants=actor.getObjectByName('Cotton_Trousers');
  scene.updateMatrixWorld(true);
  scene.traverse(o=>{
    if(sofa&&o.name==='Upholstered cover'&&o.parent.name==='Separate seat cushion'||!sofa&&o.name==='Draped botanical cotton bedspread')tops.push(o);
    if(o.name==='Upholstered cover'&&o.parent.name==='Sloped back cushion')backs.push(o);
  });
  const v=new T.Vector3(),origin=new T.Vector3(), ray=new T.Raycaster(),down=new T.Vector3(0,-1,0),rear=new T.Vector3(-1,0,0);
  const center=sofa?2.69:1.88;
  function nearest(mesh,surfaces,back){
    let closest=Infinity,supported=0;
    for(let i=0;i<mesh.geometry.attributes.position.count;i++){
      mesh.getVertexPosition(i,v).applyMatrix4(mesh.matrixWorld);
      if(Math.abs(v.z-center)>.135)continue;
      if(back){
        if(v.y<.65||v.y>.94)continue;
        ray.set(origin.set(.97,v.y,v.z),rear);
      }else{
        if(v.y<.26||v.y>.60)continue;
        ray.set(origin.set(v.x,.62,v.z),down);
      }
      const hit=ray.intersectObjects(surfaces,false)[0];
      if(hit){
        const gap=(back?v.x-hit.point.x:v.y-hit.point.y)*1000;
        closest=Math.min(gap,closest);if(Math.abs(gap)<6)supported++;
      }
    }
    return {gapMm:+closest.toFixed(2),supported};
  }
  return {seat:nearest(pants,tops,false),back:sofa?nearest(actor.getObjectByName('Cotton_Tee'),backs,true):null};
}

// Independent downward rays from the posed skin to the rendered trouser triangles.
export function lapContact(actor,side){
 const skin=actor.getObjectByName('Skin'),cloth=actor.getObjectByName('Cotton_Trousers');
 const vec=()=>new T.Vector3(),joint=skin.geometry.attributes.skinIndex;
 const ix=Object.fromEntries(skin.skeleton.bones.map((b,i)=>[b.name.replace(/^mixamorig:?/,''),i]));
 const a=vec(),origin=vec(),down=new T.Vector3(0,-1,0),hit=vec(),ray=new T.Ray();
 actor.updateMatrixWorld(true);
 const spec=['Hand','HandIndex2','HandMiddle2','HandRing2','HandPinky2','HandIndex3','HandMiddle3','HandRing3','HandPinky3'],ids=spec.map(n=>ix[side+n]),seeds=[];
 const thigh=skin.skeleton.bones[ix[side+'UpLeg']].getWorldPosition(vec()),knee=skin.skeleton.bones[ix[side+'Leg']].getWorldPosition(vec());
 const mid=vec().lerpVectors(thigh,knee,.58);
 for(let k=0;k<cloth.geometry.index.count;k+=3){
  const tri=[0,1,2].map(i=>cloth.getVertexPosition(cloth.geometry.index.getX(k+i),vec()).applyMatrix4(cloth.matrixWorld));
  if(tri.every(v=>Math.hypot(v.x-mid.x,v.z-mid.z)>.27)||tri.every(v=>v.y<mid.y))continue;
  seeds.push(tri);
 }
 const gaps=ids.map(id=>{
 let low=Infinity;
 for(let i=0;i<joint.count;i++)if(joint.getX(i)===id){
  skin.getVertexPosition(i,a).applyMatrix4(skin.matrixWorld);ray.set(origin.copy(a).addScaledVector(down,-.18),down);
  let top=-Infinity;
  for(const tri of seeds)if(ray.intersectTriangle(...tri,false,hit))top=Math.max(top,hit.y);
  if(Number.isFinite(top))low=Math.min(low,1000*(a.y-top));
 }
 return Number.isFinite(low)?+low.toFixed(2):null;
 });
 return Object.fromEntries(spec.map((n,i)=>[n,gaps[i]]));
}

// Cast outward from each posed forearm and hand vertex against the side of
// the shirt. Sleeves are allowed to cover skin and are excluded in bind space.
export function armShirtOverlap(actor) {
  const shirt=actor.getObjectByName('Cotton_Tee'),skin=actor.getObjectByName('Skin');
  actor.updateMatrixWorld(true);
  const local=actor.matrixWorld.clone().invert(), posed=(mesh,i)=>
    mesh.getVertexPosition(i,new T.Vector3()).applyMatrix4(mesh.matrixWorld).applyMatrix4(local);
  const names=mesh=>mesh.skeleton.bones.map(b=>b.name.replace(/^mixamorig:?/,''));
  const garment=shirt.geometry,clothBones=names(shirt),skinBones=names(skin),index=garment.index;
  const cloth=Array.from({length:garment.attributes.position.count},(_,i)=>posed(shirt,i));
  const tris=[];
  for(let i=0;i<index.count;i+=3){
    const ids=[index.getX(i),index.getX(i+1),index.getX(i+2)];
    if(ids.some(j=>/Arm|Hand/.test(clothBones[garment.attributes.skinIndex.getX(j)])))continue;
    const [a,b,c]=ids.map(j=>cloth[j]);
    tris.push({a,b,c,minY:Math.min(a.y,b.y,c.y),maxY:Math.max(a.y,b.y,c.y),minZ:Math.min(a.z,b.z,c.z),maxZ:Math.max(a.z,b.z,c.z)});
  }
  const ray=new T.Ray(),hit=new T.Vector3(),out={};
  for(const [side,sign] of [['Right',-1],['Left',1]]){
    ray.direction.set(sign,0,0);
    let worst=0,inside=0,samples=0;
    for(let i=0;i<skin.geometry.attributes.position.count;i++){
      const part=skinBones[skin.geometry.attributes.skinIndex.getX(i)];
      if(!part.startsWith(side+'ForeArm')&&!part.startsWith(side+'Hand'))continue;
      const v=posed(skin,i);samples++;ray.origin.copy(v);
      let crossings=0,depth=Infinity;
      for(const t of tris){
        if(v.y<t.minY||v.y>t.maxY||v.z<t.minZ||v.z>t.maxZ)continue;
        if(ray.intersectTriangle(t.a,t.b,t.c,false,hit)){
          crossings++;depth=Math.min(depth,Math.abs(hit.x-v.x));
        }
      }
      if(crossings%2 && depth>.0005){inside++;worst=Math.max(worst,depth);}
    }
    out[side]={samples,inside,depthMm:+(1000*worst).toFixed(1)};
  }
  return out;
}
