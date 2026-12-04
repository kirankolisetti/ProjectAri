import {fixtureControl} from './fixture-control.mjs';

// One connected 1BHK. World distances are metres; +Y is up.
export const spawn = {x:3.3,y:0,z:4.25}
export const tumblerSpawn = {x:1.45,y:.821,z:6.045}
export const rooms = [
  {id:'living',name:'Living & dining',x0:0,x1:5,z0:0,z1:6.8},
  {id:'bedroom',name:'Bedroom',x0:5,x1:9.2,z0:0,z1:4.4},
  {id:'bathroom',name:'Bathroom',x0:5,x1:9.2,z0:4.4,z1:6.8},
  {id:'kitchen',name:'Kitchen',x0:0,x1:5,z0:6.8,z1:10}
]
export function roomAt(x,z) {
  return rooms.find(r=>x>=r.x0 && x<=r.x1 && z>=r.z0 && z<=r.z1) || rooms[0]
}

export function buildApartment(ctx) {
  const {THREE:T,kit:k,scene,solid,action,updates,simulation:sim} = ctx
  const {m,box,cyl,rod,group,ellipsoid,mat} = k
  const shell=group(scene,'Apartment envelope')
  const H=3.02, th=.14
  const plaster=k.plaster(0xe6d5bb), ceiling=k.plaster(0xf0e5d5), skirting=k.tile(0xb4a48e,.6,.6)
  const bathTile=k.tile(0xe0d7c6,.60,.34), charcoal=mat(0x322e29,.38,.45)
  const paleFloor=k.tile(0xe5d7bf,.60), bathFloor=k.tile(0x8b8980,.30)
  for(const r of rooms) {
    const x=(r.x0+r.x1)/2,z=(r.z0+r.z1)/2
    box(shell,r.name+' floor',x,-.042,z,r.x1-r.x0,.084,r.z1-r.z0,r.id==='bathroom'?bathFloor:paleFloor)
    box(shell,r.name+' ceiling',x,H+.06,z,r.x1-r.x0+.08,.12,r.z1-r.z0+.08,ceiling)
    solid(r.id+'-ceiling',x,H+.06,z,r.x1-r.x0+.08,.12,r.z1-r.z0+.08)
  }
  let segmentId=0
  function segment(axis,fixed,lo,hi,bottom,top,wallMat=plaster,collision=true,thickness=th) {
    if(hi-lo<.002 || top-bottom<.002) return
    const along=(lo+hi)/2, y=(bottom+top)/2, length=hi-lo
    const dims=axis==='x'?[along,y,fixed,length,top-bottom,thickness]:[fixed,y,along,thickness,top-bottom,length]
    const id='wall-'+(++segmentId)
    box(shell,id,...dims,wallMat)
    if(collision)solid(id,...dims)
  }
  function wall(axis,fixed,lo,hi,holes=[],wallMat=plaster) {
    let start=lo
    for(const [c,w,b,t] of holes) {
      segment(axis,fixed,start,c-w/2,0,H,wallMat)
      segment(axis,fixed,c-w/2,c+w/2,0,b,wallMat)
      segment(axis,fixed,c-w/2,c+w/2,t,H,wallMat)
      start=c+w/2
    }
    segment(axis,fixed,start,hi,0,H,wallMat)
    let skirtStart=lo
    for(const [c,w,b] of holes.filter(h=>h[2]===0)){
      segment(axis,fixed,skirtStart,c-w/2,0,.095,skirting,false,th+.015)
      skirtStart=c+w/2
    }
    segment(axis,fixed,skirtStart,hi,0,.095,skirting,false,th+.015)
  }
  wall('x',0,-.07,9.27,[[3.15,1.06,0,2.22]])
  wall('z',0,0,10,[[2.45,2.70,.89,2.68]])
  wall('x',10,0,5,[[2.0,1.6,1.15,2.65]])
  wall('z',5,6.8,10)
  wall('x',6.8,0,5,[[3.65,1.12,0,2.23]])
  wall('z',5,0,6.8,[[3.35,1.07,0,2.22],[5.55,1.04,0,2.22]])
  wall('z',9.2,0,4.4,[[2.60,1.76,.97,2.64]])
  wall('z',9.2,4.4,6.8,[[5.55,1.22,1.85,2.68]],bathTile)
  wall('x',4.4,5,9.2)
  wall('x',6.8,5,9.2,[],bathTile)
  segment('x',4.4+.076,5.07,9.13,0,2.45,bathTile,false,.012)
  segment('z',5+.076,4.47,5.03,0,2.45,bathTile,false,.012)
  segment('z',5+.076,6.07,6.73,0,2.45,bathTile,false,.012)
  segment('z',5+.076,5.03,6.07,2.22,2.45,bathTile,false,.012)
  // The foyer entry stays within the playable apartment boundary.
  solid('entry-closed',3.15,1.11,0,1.06,2.22,.065)
  const trim=k.wood(0x755437), doorWood=k.wood(0x936b45)
  function frame(p,width,h=2.22) {
    for(const side of [-1,1])box(p,'Timber door jamb',side*(width/2-.023),h/2,0,.045,h,.184,trim,.005)
    box(p,'Door lintel',0,h-.028,0,width,.056,.184,trim,.005)
    box(p,'Threshold',0,.009,0,width,.018,.16,k.granite(0x807d70))
  }
  const entry=group(shell,'Flat entrance',3.15,0,0);frame(entry,1.06)
  box(entry,'Front door',0,1.08,.01,.968,2.16,.055,doorWood,.012)
  for(const y of [.2,.97,1.85])rod(entry,'Barrel hinge',[-.478,y,.05],[-.478,y+.07,.05],.011,m.steel)
  for(const y of [1,1.17]){
    box(entry,'Lock rose',.363,y,.049,.056,.064,.013,m.steel,.013)
    if(y===1)rod(entry,'Lever', [.365,y,.09],[.25,y+.006,.09],.014,m.chrome)
  }
  ellipsoid(entry,'Peephole',0,1.51,.046,.011,.011,.008,m.brass)
  const kitchenDoor=group(shell,'Kitchen opening',3.65,0,6.8);frame(kitchenDoor,1.12,2.23)
  function door(id,title,z,width,openingDirection) {
    const trimGroup=group(shell,title+' frame',5,0,z);trimGroup.rotation.y=-Math.PI/2;frame(trimGroup,width)
    const leafLength=width-.095
    const hingeZ=z+openingDirection*(-width/2+.048), pivot=group(shell,title+' hinged leaf',5,0,hingeZ)
    pivot.userData.dynamic=true
    const leaf=group(pivot,'Door panel')
    box(leaf,'Veneered door',leafLength/2,1.077,0,leafLength,2.15,.047,doorWood,.009)
    for(const sign of [-1,1]){
      if(id==='bath-door'){
        for(const cy of [.53,1.5]){
          box(leaf,'Recessed door panel',leafLength*.5,cy,sign*.026,leafLength*.76,.73,.006,trim,.005)
          box(leaf,'Inset timber',leafLength*.5,cy,sign*.03,leafLength*.72,.69,.008,doorWood,.005)
        }
      }
      rod(leaf,'Lock escutcheon',[leafLength-.08,1,sign*.023],[leafLength-.08,1,sign*.055],.031,m.steel)
      ellipsoid(leaf,'Door knob',leafLength-.08,1,sign*.072,.032,.033,.034,m.chrome)
    }
    const collider=solid(id,5,1.075,z,leafLength,2.15,.047)
    const closed=-openingDirection*Math.PI/2, opened=openingDirection*.035
    let angle=opened,goal=opened,angularSpeed=0
    function pose(a){
      pivot.rotation.y=a
      collider.x=5+Math.cos(a)*leafLength/2
      collider.z=hingeZ-Math.sin(a)*leafLength/2
      collider.yaw=a
    }
    pose(angle)
    function gripSide(from){
      return Math.sin(angle)*(from.x-5)+Math.cos(angle)*(from.z-hingeZ)<0 ? -1 : 1
    }
    function getTarget(side=gripSide(sim.player)){
      // The palm surrounds the room-facing half of the selected 3.3 cm knob.
      // Keep its local face fixed, even as the moving door passes the player.
      const across=side*.086,along=leafLength-.08
      return {x:5+Math.cos(angle)*along+Math.sin(angle)*across,y:1,
        z:hingeZ-Math.sin(angle)*along+Math.cos(angle)*across}
    }
    const point={id,x:4.96,z,radius:1.18,gripSide,getTarget,retreat:from=>({x:from.x<5?4.63:6.18,z}),
      kind:'toggle',label:on=>(on?'Close ':'Open ')+title.toLowerCase(),initial:true,
      onChange(on, reset=false){
        goal=on?opened:closed;angularSpeed=0
        if(reset){angle=goal;pose(angle);sim.syncBox?.(collider)}
      }}
    action(point)
    function advanceDoor(dt){
      if(Math.abs(goal-angle)<.002) return
      angularSpeed=Math.min(2.4,angularSpeed+dt*5)
      const delta=Math.sign(goal-angle)*Math.min(Math.abs(goal-angle),dt*angularSpeed), next=angle+delta
      const dx=sim.player.x-5,dz=sim.player.z-hingeZ
      const along=dx*Math.cos(next)-dz*Math.sin(next), side=dx*Math.sin(next)+dz*Math.cos(next)
      // Stop a swinging leaf at Ari's body, then continue once he steps clear.
      if(Math.abs(side)<.27 && along>-.15 && along<leafLength+.2){angularSpeed=0;return}
      angle=next;pose(angle)
    }
    if(sim.animateBox)sim.animateBox(collider,advanceDoor)
    else updates.push(advanceDoor)
  }
  door('bed-door','Bedroom door',3.35,1.07,-1)
  door('bath-door','Bathroom door',5.55,1.04,1)
  const curtainTex=curtainPrint(T)
  const cloth=new T.MeshStandardMaterial({map:curtainTex,color:0xfff1d6,side:T.DoubleSide,roughness:.94})
  function curtain(parent,x,side,base,top,width){
    const rows=15,cols=60,v=[],uv=[],idx=[]
    for(let iy=0;iy<=rows;iy++)for(let ix=0;ix<=cols;ix++){
      const u=ix/cols,t=iy/rows,flute=Math.sin(u*Math.PI*12+.16*Math.cos(t*3+u*5))
      v.push(x+(u-.5)*width*(1.12-.12*t)+side*.014*Math.sin(t*4),base+(top-base)*t+.015*(1-t)*flute,.145+(.044+.009*(1-t))*flute)
      uv.push(u*.85,t*2.5)
      if(ix<cols&&iy<rows){const a=iy*(cols+1)+ix;idx.push(a,a+1,a+cols+1,a+1,a+cols+2,a+cols+1)}
    }
    const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(v,3));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setIndex(idx);g.computeVertexNormals()
    const mesh=new T.Mesh(g,cloth);mesh.name='Gathered cotton curtain';mesh.castShadow=mesh.receiveShadow=true;parent.add(mesh)
  }
  function windowUnit(name,x,z,angle,w,base,top,curtains=false,frost=false){
    const win=group(shell,name,x,0,z);win.rotation.y=angle
    const h=top-base,mid=(base+top)/2, black=mat(0x403c34,.46,.54)
    const runsX=Math.abs(Math.sin(angle))<.5
    solid(name+' glazing',x,mid,z,runsX?w:.025,h,runsX?.025:w)
    for(const s of [-1,1])box(win,'Window side frame',s*(w/2-.029),mid,0,.058,h,.112,black,.004)
    for(const y of [base+.029,top-.029])box(win,'Window rail',0,y,0,w,.058,.115,black,.004)
    box(win,'Window sill',0,base-.023,.035,w+.11,.045,.22,k.granite(0x91887b),.008)
    if(!frost)box(win,'Sliding sash meeting rail',0,mid,-.025,.039,h-.09,.042,black,.003)
    const n=Math.round(h/(frost?.13:.18))
    for(let j=1;j<n;j++)box(win,frost?'Louvre edge':'Security grille',0,base+j*h/n,.031,w-.065,frost?.016:.015,.020,charcoal,.003)
    if(!frost) for(const f of [-.27,.27])box(win,'Grille upright',f*w,mid,.034,.012,h-.07,.019,charcoal,.002)
    if(frost){
      const diff=new T.MeshBasicMaterial({color:0xf5eed9,transparent:true,opacity:.65,side:T.DoubleSide,depthWrite:false})
      box(win,'Frosted glazing',0,mid,-.055,w-.08,h-.08,.008,diff)
    }
    if(curtains){
      rod(win,'Curtain pole',[-w/2-.28,top+.13,.15],[w/2+.28,top+.13,.15],.016,m.brass)
      for(const side of [-1,1]){
        const panelWidth=w*.18+.06, gX=side*(w/2-.076)
        ellipsoid(win,'Curtain finial',side*(w/2+.285),top+.13,.15,.034,.025,.025,m.brass)
        curtain(win,gX,side,base-.32,top+.11,panelWidth)
        for(let i=0;i<7;i++){
          const ring=new T.Mesh(new T.TorusGeometry(.024,.003,5,12),m.brass);ring.position.set(gX+(i/6-.5)*panelWidth,top+.127,.15);ring.rotation.y=Math.PI/2;win.add(ring)
        }
      }
    }
    // Plate sits several metres from the glass to preserve parallax against the moving grille.
    if(frost)return // The east-facing windows share the same courtyard wall.
    const photo=new T.Mesh(new T.PlaneGeometry(24,9.6),courtyardMat)
    photo.position.set(0,2.0,-5.1);photo.name='Colony beyond '+name;win.add(photo)
  }
  const courtyard=new T.TextureLoader().load('./assets/courtyard.jpg');courtyard.colorSpace=T.SRGBColorSpace
  const courtyardMat=new T.MeshBasicMaterial({map:courtyard,toneMapped:false})
  windowUnit('Living room window',0,2.45,Math.PI/2,2.70,.89,2.68,true)
  windowUnit('Bedroom window',9.2,2.6,-Math.PI/2,1.76,.97,2.64,true)
  windowUnit('Kitchen window',2,10,Math.PI,1.6,1.15,2.65)
  windowUnit('Bathroom window',9.2,5.55,-Math.PI/2,1.22,1.85,2.68,false,true)
  function fan(id,title,x,z,tint,swX,swZ,swAngle) {
    const iron=mat(tint,.46,.24), ceilingGroup=group(shell,title,x,H,z)
    cyl(ceilingGroup,'Canopy',0,-.037,0,.085,.045,.078,iron)
    cyl(ceilingGroup,'Downrod',0,-.13,0,.013,.014,.16,iron)
    const blades=group(ceilingGroup,'Fan rotor',0,-.245,0);blades.userData.dynamic=true
    ellipsoid(blades,'Motor housing',0,.016,0,.104,.069,.104,iron)
    for(let i=0;i<3;i++){
      const arm=group(blades,'Blade bracket');arm.rotation.y=i*Math.PI*2/3
      const curve=new T.Shape();curve.moveTo(.075,-.022);curve.bezierCurveTo(.22,-.018,.47,-.032,.64,-.018);curve.quadraticCurveTo(.675,.01,.65,.073);curve.bezierCurveTo(.49,.102,.28,.096,.15,.066);curve.lineTo(.075,.031);curve.closePath()
      const geo=new T.ExtrudeGeometry(curve,{depth:.007,bevelEnabled:true,bevelSize:.004,bevelThickness:.002,bevelSegments:2,curveSegments:8});geo.rotateX(-Math.PI/2)
      const blade=new T.Mesh(geo,iron);blade.castShadow=true;arm.add(blade)
    }
    const plate=group(shell,title+' switch unit',swX,1.17,swZ);plate.rotation.y=swAngle
    box(plate,'Switch plate',0,0,0,.172,.091,.018,m.cream,.005)
    for(const i of [-1,1])box(plate,'Rocker',i*.044,0,.012,.031,.054,.014,m.white,.003)
    const rocker=box(plate,'Fan switch',0,0,.014,.031,.054,.015,m.white,.003)
    const control=fixtureControl(rocker,[0,.016,.0075],'press',v=>rocker.rotation.x=.18-.36*v,1)
    let on=true,rate=2.4
    updates.push(dt=>{rate+=(Number(on)*2.4-rate)*(1-Math.exp(-dt*.75));blades.rotation.y+=rate*dt})
    action({id,x:swX+Math.sin(swAngle)*.3,z:swZ+Math.cos(swAngle)*.3,radius:1.08,kind:'toggle',control, approach:{x:swX+Math.sin(swAngle)*.51,z:swZ+Math.cos(swAngle)*.51},label:b=>(b?'Switch off ':'Switch on ')+title.toLowerCase(),initial:true,onChange:b=>{on=b}})
  }
  fan('living-fan','Living room fan',2.42,2.85,0x634637,2.42,.084,0)
  fan('bed-fan','Bedroom fan',7.25,2.03,0xcdc3aa,5.09,2.45,Math.PI/2)
}

function curtainPrint(T) {
  const c=document.createElement('canvas'); c.width=c.height=256
  const d=c.getContext('2d');d.fillStyle='#fcf5e5';d.fillRect(0,0,256,256)
  for(let i=0;i<256;i+=2){d.fillStyle=i%4?'#f1eadc':'#f7f0e1';d.fillRect(i,0,1,256)}
  for(const [sx,sy] of [[25,20],[142,112],[210,-64],[-60,158]]){
    d.save(); d.translate(sx,sy);d.rotate(-.28);d.strokeStyle='#d6c7a6';d.fillStyle='#e1d2b5';d.lineWidth=1
    d.beginPath();d.moveTo(0,122);d.bezierCurveTo(58,88,-17,41,30,0);d.stroke()
    for(let i=0;i<8;i++){
      const y=12+i*13,x=18+12*Math.sin(y*.055),s=i%2?-1:1
      d.save();d.translate(x,y);d.rotate(s*.76);d.beginPath();d.ellipse(s*4,-4,3.5,8,.4,0,Math.PI*2);d.fill();d.restore()
    }d.restore()
  }
  const tex=new T.CanvasTexture(c);tex.wrapS=tex.wrapT=T.RepeatWrapping;tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=4;return tex
}
