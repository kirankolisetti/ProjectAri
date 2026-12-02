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
