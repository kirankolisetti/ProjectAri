import * as T from 'three';

const fingers=['Thumb','Index','Middle','Ring','Pinky'];
function roundedBox(v,x,y,z,r){
  const a=Math.abs(v.x)-x+r,b=Math.abs(v.y)-y+r,c=Math.abs(v.z)-z+r;
  return Math.hypot(Math.max(a,0),Math.max(b,0),Math.max(c,0))+Math.min(Math.max(a,b,c),0)-r;
}
// Read the posed skin in the visible object's frame. Run only for QA.
export function measureHouseholdGrip(skin,item) {
  const pts=skin.geometry.attributes, bones=skin.skeleton.bones;
  const meshes=[], p=new T.Vector3(),v=new T.Vector3(),axes=new T.Quaternion().fromArray(item.spec.frame).invert();
  const q=item.mesh.quaternion.clone().invert();
  const id=item.id,hook=['bucket','case','box'].includes(id),flat=id==='remote'||id==='book';
  const targets=hook?['Index2','Middle2','Ring2','Pinky2']:id==='ladle'?['Thumb3','Index3','Middle3']:
    ['Thumb3','Index3','Middle3','Ring3','Pinky3'];
  for(let side=0;side<item.sockets.length;side++){
    const prefix=side?'LeftHand':'RightHand',minima=new Map(),socket=item.sockets[side];
    let overlap=0,bodyOverlap=0,buttonGap=Infinity;
    const groups=bones.map(b=>b.name.split(':').pop().replace(/^mixamorig/,''));
    for(let i=0;i<pts.position.count;i++){
      const name=groups[pts.skinIndex.getX(i)];
      if(!name.startsWith(prefix))continue;
      skin.getVertexPosition(i,p).applyMatrix4(skin.matrixWorld).sub(item.mesh.position).applyQuaternion(q);
      if(id==='remote'&&name===prefix+'Thumb3'){
        const b=item.powerButton.position;
        const rim=Math.max(0,Math.hypot(p.x-b.x,p.z-b.z)-.004);
        buttonGap=Math.min(buttonGap,Math.hypot(rim,p.y-b.y-.001));
      }
      if(id==='box'||id==='case')bodyOverlap=Math.max(bodyOverlap,-roundedBox(p,...item.spec.size.map(n=>n/2),.005));
      v.copy(p).sub(socket).applyQuaternion(axes);
      let distance;
      if(flat)distance=id==='remote'?roundedBox(v,.009,.076,.023,.003):roundedBox(v,.0105,.084,.052,.003);
      else{
        const r=id==='bottle'?.029:id==='bucket'?.010:id==='ladle'?.007:.012;
        distance=Math.max(Math.hypot(v.x,v.z)-r,Math.abs(v.y)-.072);
      }
      const digit=name.slice(prefix.length)||'Palm';
      minima.set(digit,Math.min(minima.get(digit)??Infinity,distance));
      overlap=Math.max(overlap,-distance);
    }
    const contacts=Object.fromEntries(targets.map(n=>[n,+(1000*minima.get(n)).toFixed(2)]));
    meshes.push({hand:side?'left':'right',contacts,...(id==='remote'?{buttonGapMm:+(1000*buttonGap).toFixed(2)}:{}),errorMm:Math.max(...Object.values(contacts).map(Math.abs)),overlapMm:+(overlap*1000).toFixed(2),bodyOverlapMm:+(bodyOverlap*1000).toFixed(2)});
  }
  return meshes;
}

export function fingerSections(skin) {
  const a=skin.geometry.attributes, bones=skin.skeleton.bones;
  const names=bones.map(b=>b.name.split(':').pop().replace(/^mixamorig/,''));
  const inverse=skin.skeleton.boneInverses;
  const bind=i=>new T.Vector3().setFromMatrixPosition(inverse[i].clone().invert());
  const sections=[];
  for(const side of ['Right','Left'])for(const digit of fingers){
    const name=side+'Hand'+digit,mid=names.indexOf(name+'2'),end=names.indexOf(name+'3');
    const start=bind(mid),axis=bind(end).sub(start),half=axis.length()*.5;
    axis.normalize();
    const selected=[],v=new T.Vector3();
    for(let i=0;i<a.position.count;i++){
      if(a.skinIndex.getX(i)!==mid)continue;
      v.fromBufferAttribute(a.position,i);
      if(Math.abs(v.clone().sub(start).dot(axis)-half)<.005)selected.push([i,v.clone()]);
    }
    const pairs=[];
    for(let i=0;i<selected.length;i++)for(let j=0;j<i;j++){
      const [k,x]=selected[i],[l,y]=selected[j],chord=v.subVectors(x,y),width=chord.length();
      if(width>.009&&Math.abs(chord.dot(axis))<.0025)pairs.push({k,l,width});
    }
    pairs.sort((a,b)=>b.width-a.width);
    sections.push({name,pairs:pairs.slice(0,Math.max(1,Math.ceil(pairs.length*.30)))});
  }
  return sections;
}

export function measureFingerSections(skin,sections) {
  const a=new T.Vector3(),b=new T.Vector3();
  return sections.map(({name,pairs})=>{
    let minimum=1,maximum=1;
    for(const {k,l,width} of pairs){
      skin.getVertexPosition(k,a).applyMatrix4(skin.matrixWorld);skin.getVertexPosition(l,b).applyMatrix4(skin.matrixWorld);
      const ratio=a.distanceTo(b)/width;
      minimum=Math.min(minimum,ratio);maximum=Math.max(maximum,ratio);
    }
    return {name,min:minimum,max:maximum,count:pairs.length};
  });
}
