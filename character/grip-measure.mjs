import * as T from 'three';

const fingers=['Thumb','Index','Middle','Ring','Pinky'];
function roundedBox(v,x,y,z,r){
  const a=Math.abs(v.x)-x+r,b=Math.abs(v.y)-y+r,c=Math.abs(v.z)-z+r;
  return Math.hypot(Math.max(a,0),Math.max(b,0),Math.max(c,0))+Math.min(Math.max(a,b,c),0)-r;
}

// At pickup, sample only skin attached to the pads used by this grip. Test in
// the real object's frame while it is still on its support and under physics.
export function createPickupSupport(skin) {
  const digits=skin.skeleton.bones.map(b=>/^(Right|Left)Hand(Thumb|Index|Middle|Ring|Pinky)([23])$/.exec(b.name.replace(/^mixamorig:?/,'')));
  const pads=[{},{}], attr=skin.geometry.attributes;
  for(let i=0;i<attr.position.count;i++){
    const digit=digits[attr.skinIndex.getX(i)];
    if(digit)(pads[digit[1]==='Right'?0:1][digit[2]+digit[3]]??=[]).push(i);
  }
  const point=new T.Vector3(), local=new T.Vector3(), inv=new T.Quaternion(), frameInv=new T.Quaternion();
  function hasGripSupport(id,center,rotation,sockets,frame) {
    if(sockets.length!==(id==='box'?2:1))return false;
    inv.copy(rotation).invert();frameInv.copy(frame).invert();
    const hook=id==='bucket'||id==='case'||id==='box',flat=id==='remote'||id==='book';
    const supportFace=id==='remote'?.009:.0105;
    const groups=hook?['Index2','Middle2','Ring2','Pinky2']:
      flat?['Thumb3','Index3','Middle3','Ring3','Pinky3']:['Thumb3','Index3','Middle3'];
    for(let side=0;side<sockets.length;side++){
      let count=0,thumbAngle=0,opposed=false;
      for(const digit of groups){
        const thumb=digit==='Thumb3';
        let nearest=Infinity,angle=0;
        for(const i of pads[side][digit]){
          skin.getVertexPosition(i,point).applyMatrix4(skin.matrixWorld).sub(center).applyQuaternion(inv);
          if(hook && point.y>sockets[side].y-.003)continue;
          if(flat && (thumb?point.y:-point.y)<supportFace-.003)continue;
          local.copy(point).sub(sockets[side]).applyQuaternion(frameInv);
          let gap;
          if(flat){
            gap=id==='remote'?roundedBox(point,.023,.009,.076,.003):roundedBox(point,.052,.0105,.084,.003);
          }else{
            const radius=id==='tumbler'?.031+.006*(local.y+.055)/.107:
              id==='bottle'?.029:id==='ladle'?.007:id==='bucket'?.010:.012;
            if(Math.abs(local.y)>(id==='tumbler'?.052:.072))continue;
            gap=Math.hypot(local.x,local.z)-radius;
          }
          if(gap<nearest){nearest=gap;angle=Math.atan2(local.x,local.z);}
        }
        if(nearest<-.0045 || nearest>.0045){
          if(thumb || (!hook && !flat))return false;
          continue;
        }
        count++;
        if(thumb)thumbAngle=angle;
        else if(Math.cos(angle-thumbAngle)<0)opposed=true;
      }
      if(count<3 || (!hook && !flat && !opposed))return false;
    }
    return true;
  }

  const starts=new Float64Array(5),ends=new Float64Array(5),curl=new Float64Array(5);
  let samplingCup=false;
  function resetCupClosure(){if(samplingCup)curl.fill(0);samplingCup=false;}
  function cupClosure(grip,limb,dt){
    if(grip.amount<.93){resetCupClosure();return curl;}
    limb.hand.updateWorldMatrix(true,true);
    skin.updateWorldMatrix(true,false);
    inv.copy(grip.rotation).invert();
    for(const [digit,name] of fingers.entries()){
      let gap=Infinity;
      for(const index of pads[0][name+'3']){
        skin.getVertexPosition(index,point).applyMatrix4(skin.matrixWorld).sub(grip.position).applyQuaternion(inv);
        const height=T.MathUtils.clamp(point.y,-.055,.052);
        const radial=Math.hypot(point.x,point.z)-(.031+.006*(height+.055)/.107);
        gap=Math.min(gap,point.y===height?radial:Math.hypot(Math.max(0,radial),point.y-height));
      }
      if(!samplingCup){
        let arc=0;
        for(let j=digit*3;j<digit*3+3;j++)
          arc=Math.max(arc,limb.fingers[j].local.angleTo(limb.fits.tumbler.pose[j]));
        starts[digit]=T.MathUtils.clamp(gap*2.8,.01,.25);
        ends[digit]=Math.min(.97,starts[digit]+.24+arc*.36);
      }
      const demand=T.MathUtils.smoothstep(grip.closure,starts[digit],ends[digit]);
      // The final few millimetres of pad travel take load more slowly.
      const rate=2.8+5*T.MathUtils.smoothstep(gap,.001,.010);
      curl[digit]=Math.min(demand,curl[digit]+rate*dt);
    }
    samplingCup=true;
    return curl;
  }
  return {hasGripSupport,cupClosure,resetCupClosure};
}

export function sustainedSupport(gesture,touching) {
  if(!touching){gesture.padContactSince=null;return false;}
  gesture.padContactSince??=gesture.time;
  return gesture.time-gesture.padContactSince>=.030;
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
    let overlap=0,bodyOverlap=0,buttonGap=Infinity,capClearance=Infinity;
    const supports=new Map(),samples={};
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
      if(flat)distance=id==='remote'?roundedBox(p,.023,.009,.076,.003):roundedBox(p,.052,.0105,.084,.003);
      else{
        const r=id==='bottle'?.029:id==='bucket'?.010:id==='ladle'?.007:.012;
        distance=Math.max(Math.hypot(v.x,v.z)-r,Math.abs(v.y)-.072);
      }
      const digit=name.slice(prefix.length)||'Palm';
      if(id==='bottle')capClearance=Math.min(capClearance,Math.hypot(Math.max(0,Math.hypot(p.x,p.z)-.017),Math.max(0,.1095-p.y,p.y-.1245)));
      if((hook && p.y-socket.y<-.004) || (id==='book' && (digit==='Thumb3'?p.y>.009:p.y<-.009))){
        supports.set(digit,Math.min(supports.get(digit)??Infinity,Math.abs(distance)));
      }
      if(hook&&(digit==='Thumb3'||digit==='Index1')){
        (samples[digit]??=[]).push(p.clone());
      }
      minima.set(digit,Math.min(minima.get(digit)??Infinity,distance));
      overlap=Math.max(overlap,-distance);
    }
    const contacts=Object.fromEntries(targets.map(n=>[n,+(1000*minima.get(n)).toFixed(2)]));
    const detail={};
    if(hook||id==='book'){
      detail.supportMm=Object.fromEntries(targets.map(k=>[k,supports.has(k)?+(1000*supports.get(k)).toFixed(2):null]));
    }
    if(hook){
      let distance=Infinity;
      for(const thumb of samples.Thumb3)for(const index of samples.Index1)distance=Math.min(distance,thumb.distanceTo(index));
      detail.thumbIndexClearanceMm=+(distance*1000).toFixed(2);
    }
    if(id==='bottle')detail.capClearanceMm=+(capClearance*1000).toFixed(2);
    meshes.push({...detail,hand:side?'left':'right',contacts,...(id==='remote'?{buttonGapMm:+(1000*buttonGap).toFixed(2)}:{}),errorMm:Math.max(...Object.values(contacts).map(Math.abs)),overlapMm:+(overlap*1000).toFixed(2),bodyOverlapMm:+(bodyOverlap*1000).toFixed(2)});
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

const vec=()=>new T.Vector3();
const boneName=b=>b.name.replace(/^mixamorig:?/,'');
function mapBones(skin){return Object.fromEntries(skin.skeleton.bones.map((b,i)=>[boneName(b),i]));}
function ring(skin,axis,center,side,name,radius){
 const geo=skin.geometry,attr=geo.attributes.position,ix=geo.index;
 const support=skin.geometry.attributes.skinIndex, bones=skin.skeleton.bones.map(boneName);
 const a=vec(),b=vec(),q=vec(), flat=vec().set(0,1,0);
 if(Math.abs(axis.dot(flat))>.85)flat.set(0,0,1);
 flat.addScaledVector(axis,-flat.dot(axis)).normalize();
 const cross=vec().crossVectors(axis,flat),points=[];
 const seen=new Set();
 for(let n=0;n<ix.count;n+=3)for(let k=0;k<3;k++){
   const u=ix.getX(n+k),v=ix.getX(n+(k+1)%3);
   if(!bones[support.getX(u)].startsWith(side)||!bones[support.getX(v)].startsWith(side))continue;
   a.fromBufferAttribute(attr,u);b.fromBufferAttribute(attr,v);
   const h1=q.subVectors(a,center).dot(axis),h2=q.subVectors(b,center).dot(axis);
   if((h1<0)===(h2<0))continue;
   const t=h1/(h1-h2);q.lerpVectors(a,b,t);
   if(q.distanceTo(center)>radius)continue;
   const key=q.toArray().map(x=>Math.round(x*1e6)).join(',');
   if(seen.has(key))continue;seen.add(key);
   const bind=q.clone(),offset=q.sub(center);
   points.push({u,v,t,bind,angle:Math.atan2(offset.dot(cross),offset.dot(flat))});
 }
 points.sort((a,b)=>a.angle-b.angle);
 const chords=[];
 for(let i=0;i<points.length;i++){
  let j=i,opposite=Infinity;
  for(let k=0;k<points.length;k++){
   const d=Math.abs(Math.PI-Math.abs(points[k].angle-points[i].angle));
   if(d<opposite){opposite=d;j=k;}
  }
  const width=points[i].bind.distanceTo(points[j].bind);
  if(opposite<.23&&width>.012&&i<j)chords.push({i,j,width});
 }
 return {name,points,chords};
}
export function wristRings(skin){
 const ix=mapBones(skin),bind=n=>vec().setFromMatrixPosition(skin.skeleton.boneInverses[ix[n]].clone().invert()),rings=[];
 for(const side of ['Right','Left']){
  const wrist=bind(side+'Hand'),fore=bind(side+'ForeArm'),axis=vec().subVectors(wrist,fore).normalize();
  for(const [id,offset] of [['Wrist',0],['DistalForearm',-.025]]){
   rings.push(ring(skin,axis,wrist.clone().addScaledVector(axis,offset),side,side+id,.060));
  }
  const start=bind(side+'HandThumb2'),end=bind(side+'HandThumb3'),thumbAxis=vec().subVectors(end,start).normalize();
  // Only the skin of the thumb is permitted to enter this section at the web.
  rings.push(ring(skin,thumbAxis,start.clone().lerp(end,.22),side,side+'ThumbBase',.015));
 }
 return rings;
}
export function measureWristRings(skin,rings){
 const a=vec(),b=vec();
 return rings.map(({name,points,chords})=>{
  const posed=points.map(p=>skin.getVertexPosition(p.u,a).lerp(skin.getVertexPosition(p.v,b),p.t).applyMatrix4(skin.matrixWorld).clone());
  const ratios=chords.map(c=>posed[c.i].distanceTo(posed[c.j])/c.width);
  const perimeter=p=>p.reduce((sum,v,i)=>sum+v.distanceTo(p[(i+1)%p.length]),0);
  return {name,count:chords.length,minPct:+(Math.min(...ratios)*100).toFixed(2),perimeterPct:+(100*perimeter(posed)/perimeter(points.map(p=>p.bind))).toFixed(2)};
 });
}
export function handGeometry(skin,side){
 const bones=skin.skeleton.bones,ix=mapBones(skin),pos=n=>bones[ix[side+n]].getWorldPosition(vec());
 const hand=pos('Hand'),elbow=pos('ForeArm'),shoulder=pos('Arm'),knuckle=pos('HandMiddle1');
 const thumb=pos('HandThumb3'),index=pos('HandIndex2');
 return {wristAngle:+(T.MathUtils.radToDeg(vec().subVectors(hand,elbow).angleTo(vec().subVectors(knuckle,hand)))).toFixed(2),
 thumbIndexMm:+(thumb.distanceTo(index)*1000).toFixed(2),wrist:hand.toArray(),elbow:elbow.toArray(),shoulder:shoulder.toArray()};
}
