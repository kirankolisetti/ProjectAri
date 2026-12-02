// The fixture groups use metres. Each local back wall lies at z = 0, facing +z.
function fixtureTools(T, k) {
  const m = k.m;
  const materialCache = new Map();
  function mat(color, roughness, metalness = 0, extra = {}) {
    const key=JSON.stringify([color,roughness,metalness,extra]);
    if(!materialCache.has(key)) materialCache.set(key,
      new T.MeshStandardMaterial({color,roughness,metalness,...extra}));
    return materialCache.get(key);
  }
  const grey = mat(0xaaa398, .39, .08);
  const edge = mat(0x5b554d, .58);
  const enamel = mat(0xf2eee4, .17, .03);
  const stainless = mat(0xb2b0a8, .26, .86);
  const aluminium = mat(0xc2beb2, .38, .75);
  const dark = mat(0x252522, .6);
  const chrome = m.chrome;
  const rubber = mat(0x252626, .86);
  const glass = mat(0xb5b8ab, .2, .2);
  const cream = mat(0xeee4cf, .25);
  const slate = mat(0x625e56, .63);
  const grout = mat(0xa9a397, .87);
  const vector = xyz => new T.Vector3(...xyz);
  const mesh = (p, name, geometry, material, x=0, y=0, z=0) => {
    const item = new T.Mesh(geometry, material);
    item.name = name;
    item.position.set(x,y,z);
    item.castShadow = true;
    item.receiveShadow = true;
    p.add(item);
    return item;
  };
  const box = (p,n,x,y,z,w,h,d,material,r=0) => k.box(p,n,x,y,z,w,h,d,material,r);
  const cyl = (p,n,x,y,z,rt,rb,h,material,seg=28) => k.cyl(p,n,x,y,z,rt,rb,h,material,seg);
  const group = (p,n,x=0,y=0,z=0) => k.group(p,n,x,y,z);
  const ball = (p,n,x,y,z,rx,ry,rz,material) => k.ellipsoid(p,n,x,y,z,rx,ry,rz,material);
  const rod = (p,n,a,b,r,material) => k.rod(p,n,a,b,r,material);
  const tube = (p,n,coords,r,material,sub=20) => mesh(p,n,new T.TubeGeometry(
    new T.CatmullRomCurve3(coords.map(vector)),sub,r,8,false),material);
  const ring = (p,n,x,y,z,r,thickness,material) => {
    const o = mesh(p,n,new T.TorusGeometry(r,thickness,7,32),material,x,y,z);
    o.rotation.x = Math.PI/2;
    return o;
  };
  const turned = (p,n,x,y,z,profile,material,sx=1,sz=1,segments=40) => {
    const o = mesh(p,n,new T.LatheGeometry(profile.map(([r,h])=>new T.Vector2(r,h)),segments),material,x,y,z);
    o.scale.set(sx,1,sz);
    return o;
  };
  // These opaque perforations and etched grilles stay legible at player eye level.
  function holes(p,x,y,z,radius,material,count,face='up') {
    const q = group(p,'Perforations',x,y,z);
    if(face==='front') q.rotation.x=Math.PI/2;
    for(let i=0;i<count;i++){
      const t=i/count*Math.PI*2;
      cyl(q,'Perforation', Math.cos(t)*radius,0,Math.sin(t)*radius,.0035,.0035,.001,material,6);
    }
  }
  function railPull(p,x,y,z,horizontal=false,length=.17){
    const q=group(p,'Brushed bar handle',x,y,z);
    if(horizontal) q.rotation.z=Math.PI/2;
    for(const a of [-1,1]) rod(q,'Standoff',[0,a*length/2,0],[0,a*length/2,.031],.006,stainless);
    rod(q,'Grip',[0,-length/2-.009,.031],[0,length/2+.009,.031],.008,stainless);
  }
  function backTile(p,width,height,y0,tileW,tileH,color=cream, gap=.0026) {
    box(p,'Grouted backing',0,y0+height/2,.004,width,height,.009,grout);
    const nx=Math.ceil(width/tileW),ny=Math.ceil(height/tileH);
    for(let j=0;j<ny;j++){
      const h=Math.min(tileH,height-j*tileH);
      for(let i=0;i<nx;i++){
        const w=Math.min(tileW,width-i*tileW);
        box(p,'Glazed field tile',-width/2+i*tileW+w/2,y0+j*tileH+h/2,.013,w-gap,h-gap,.012,color);
      }
    }
  }
  function cloth(p,name,x,y,z,width,height,material) {
    const g=new T.PlaneGeometry(width,height,22,18),a=g.attributes.position;
    for(let i=0;i<a.count;i++){
      const u=a.getX(i)/width+.5,v=.5-a.getY(i)/height;
      a.setZ(i,.012*Math.sin(u*18+.8*v) * (.28+.72*v)+.006*Math.cos(12*v+7*u));
      a.setY(i,a.getY(i)+v*.006*Math.sin(u*14));
    }
    g.computeVertexNormals();
    material.side=T.DoubleSide;
    return mesh(p,name,g,material,x,y,z);
  }
  return {T,k,m,mat,grey,edge,enamel,stainless,aluminium,dark,chrome,rubber,glass,cream,slate,grout,
    mesh,box,cyl,group,ball,rod,tube,ring,turned,holes,railPull,backTile,cloth};
}

function teaTowelMaterial(T) {
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=256;
  const c=canvas.getContext('2d');
  c.fillStyle='#e5dcbd'; c.fillRect(0,0,256,256);
  for(const n of [11,19,68,71,122,129,184,187,239,246]){
    c.fillStyle='rgba(137,43,43,.66)'; c.fillRect(n,0,3,256); c.fillRect(0,n,256,3);
    c.fillStyle='rgba(94,39,29,.26)'; c.fillRect(n+4,0,1,256); c.fillRect(0,n+4,256,1);
  }
  for(let i=0;i<256;i+=2){
    c.fillStyle='rgba(94,85,70,.14)';c.fillRect(i,0,1,256);
    c.fillStyle='rgba(255,255,247,.2)';c.fillRect(0,i,256,1);
  }
  const t=new T.CanvasTexture(canvas);
  t.colorSpace=T.SRGBColorSpace; t.anisotropy=4;
  return new T.MeshStandardMaterial({map:t,roughness:.98,side:T.DoubleSide});
}

function plant(p,x,y,z,h,a,metalPot=false) {
  const {group,turned,ball,tube,mesh,mat,T,m}=a;
  const q=group(p,'Money plant',x,y,z), s=h/.36;
  q.scale.setScalar(s);
  const clay=metalPot?a.aluminium:mat(0xaf7751,.83);
  turned(q,'Planter',0,0,0,[[.053,.002],[.059,.006],[.076,.113],[.081,.114],[.08,.125],[.073,.125],[.07,.115]],clay);
  ball(q,'Potting soil',0,.116,0,.07,.005,.07,m.soil);
  const greens=[0x60783b,0x889a49,0x526e35].map(v=>mat(v,.6,0,{side:T.DoubleSide}));
  const form=new T.Shape();
  form.moveTo(0,0); form.bezierCurveTo(-.033,-.02,-.055,.014,-.026,.06);
  form.quadraticCurveTo(-.01,.086,0,.101); form.bezierCurveTo(.012,.073,.069,.032,.035,-.002); form.quadraticCurveTo(.018,-.014,0,0);
  const leafGeo=new T.ShapeGeometry(form,7), aa=leafGeo.attributes.position;
  for(let j=0;j<aa.count;j++) aa.setZ(j,.009*Math.sin(Math.PI*aa.getY(j)/.1)-Math.abs(aa.getX(j))*.29);
  leafGeo.computeVertexNormals();
  for(let i=0;i<10;i++){
    const theta=i*2.4, drape=i%3===0;
    const X=Math.cos(theta)*(.067+.029*(i%3)), Z=Math.sin(theta)*(.067+.029*(i%3));
    const Y=.119+(drape?-.035:.04+(i%4)*.02);
    tube(q,'Stem',[[.01,.116,0],[X*.48,.21,Z*.48],[X,Y,Z]],.0028,greens[2],10);
    const o=mesh(q,'Pothos leaf',leafGeo,greens[i%3],X,Y,Z);
    o.rotation.set(drape?1.93:.47,theta,Math.sin(theta)*.57);
  }
}

function faucet(p,x,y,z,a,kitchen=true) {
  const {group,cyl,rod,ball,tube,chrome,stainless}=a,q=group(p,'Tap',x,y,z);
  if(kitchen){
    cyl(q,'Base plate',0,.006,0,.036,.041,.012,chrome);
    cyl(q,'Mixer base',0,.047,0,.028,.03,.08,chrome);
    tube(q,'Gooseneck spout',[[0,.062,0],[0,.22,0],[0,.292,.042],[0,.283,.108],[0,.22,.14],[0,.192,.141]],.011,chrome,24);
    cyl(q,'Aerator',0,.188,.141,.014,.014,.017,stainless);
    rod(q,'Tap axle',[.01,.061,0],[.052,.061,0],.012,chrome);
    const lever=group(q,'Tap lever',.048,.054,0);
    lever.userData.dynamic=true;
    rod(lever,'Handle tip',[0,0,0],[.002,.078,.181],.007,chrome);
    return lever;
  } else {
    cyl(q,'Base plate',0,.007,0,.03,.036,.014,chrome);
    cyl(q,'Mixer body',0,.053,0,.028,.033,.08,chrome);
    ball(q,'Valve crown',0,.092,0,.029,.018,.03,chrome);
    tube(q,'Mixer nose',[[0,.068,0],[0,.077,.037],[0,.073,.087],[0,.061,.096]],.014,chrome,10);
    return boxLever(q);
  }
  function boxLever(root){
    const lever=group(root,'Mixer handle',0,.102,-.005);
    lever.userData.dynamic=true;
    const handle=a.box(lever,'Lever',0,.008,.029,.023,.012,.065,chrome,.004);
    handle.rotation.x=.1;
    return lever;
  }
}

function cabinetRun(q,width,a,{upper=false,y=0,depth=.58,drawers=false}={}) {
  const {box,railPull,grey,edge,dark}=a;
  const bottom=upper?y:.093, top=upper?y+.66:.858, h=top-bottom;
  const n=Math.max(1,Math.round(width/(upper?.53:.58)));
  if(!upper) box(q,'Recessed plinth',0,.052,depth*.45,width-.025,.104,depth*.9,dark);
  const carcaseHeight=upper?h:h-.18;
  box(q,'Cabinet carcase',0,bottom+carcaseHeight*.5,depth*.48,width,carcaseHeight,depth*.96,edge);
  for(let i=0;i<n;i++){
    const w=width/n,x=-width/2+(i+.5)*w;
    if(drawers && i===Math.floor(n/2)){
      for(let j=0;j<3;j++){
        const panelH=h/3;
        box(q,'Drawer front',x,bottom+panelH*(j+.5),depth-.006,w-.007,panelH-.005,.025,grey,.003);
        railPull(q,x,bottom+panelH*(j+.7),depth+.005,true,.17);
      }
    } else {
      box(q,'Laminate door',x,bottom+h*.5,depth-.006,w-.006,h-.005,.025,grey,.003);
      railPull(q,x+(i%2===0?1:-1)*(w*.5-.056),upper?bottom+.14:top-.122,depth+.005);
    }
  }
}

function sinkCounter(q,width,sinkX,a) {
  const {box,turned,stainless,dark,holes,m}=a;
  const y=.882, depth=.65, sx=sinkX, cutW=.63, cutD=.385, z=.35;
  const x0=-width/2,x1=width/2,left=sx-cutW/2,right=sx+cutW/2;
  function slab(x,y,z,w,d,ma){
    if(w>.001 && d>.001) box(q,'Polished granite',x,y,z,w,.046,d,ma,.005);
  }
  slab((x0+left)/2,y,depth/2,left-x0,depth,m.granite);
  slab((right+x1)/2,y,depth/2,x1-right,depth,m.granite);
  slab(sx,y,(z-cutD/2)/2,cutW,z-cutD/2,m.granite);
  const lip=z+cutD/2;
  slab(sx,y,(lip+depth)/2,cutW,depth-lip,m.granite);
  // The sink has a recessed, continuously curved metal well and rolled rim.
  const shape=[[.022,-.134],[.14,-.131],[.235,-.101],[.28,-.055],[.293,-.008],[.3,.002],[.32,.004],[.323,0]];
  const bowl=turned(q,'Pressed steel sink',sx,.908,z,shape,stainless,1.07,.69,56);
  bowl.material.side=a.T.DoubleSide;
  const well=a.group(q,'Sink rim',sx,.907,z);
  const corners=.035;
  function roundedRectangle(w,d){
    const points=[];
    for(const [cx,cz,t] of [[w/2-corners,d/2-corners,0],[-w/2+corners,d/2-corners,Math.PI/2],[-w/2+corners,-d/2+corners,Math.PI],[w/2-corners,-d/2+corners,Math.PI*1.5]]){
      for(let i=0;i<6;i++){
        const angle=t+i/5*Math.PI/2;
        points.push([cx+corners*Math.cos(angle),.004,cz+corners*Math.sin(angle)]);
      }
    }
    points.push(points[0]);
    a.tube(well,'Pressed sink lip',points,.006,stainless,54);
  }
  roundedRectangle(.68,.44);
  // Square corner flanges fill the narrow gap between the oval stamping and stone.
  const outline = new a.T.Shape();
  outline.moveTo(-.342,-.222); outline.lineTo(.342,-.222);outline.lineTo(.342,.222);outline.lineTo(-.342,.222);outline.closePath();
  const hole=new a.T.Path();hole.absellipse(0,0,.313,.205,0,Math.PI*2,true,0);outline.holes.push(hole);
  const flange=a.mesh(q,'Sink flange',new a.T.ShapeGeometry(outline,28),stainless,sx,.907,z);flange.rotation.x=-Math.PI/2;
  a.cyl(q,'Waste strainer',sx,.777,z,.035,.035,.006,stainless);
  holes(q,sx,.781,z,.019,dark,8);
  return faucet(q,sx,.905,.123,a);
}

function spiceRack(p,x,z,a){
  const {mat,group,turned,cyl,stainless,dark,box}=a;
  const q=group(p,'Spice jars',x,.905,z);
  const spices=[0xc7a051,0x8d5a30,0x5c513d,0xb5a27f];
  const glass=mat(0xe0e3da,.17,.1,{transparent:true,opacity:.24,depthWrite:false});
  for(let i=0;i<3;i++){
    const jar=group(q,'Glass jar',(i-1)*.104,0,(i%2)*.012);
    turned(jar,'Glass shell',0,0,0,[[.032,0],[.042,.006],[.043,.136],[.037,.144],[.035,.153]],glass);
    cyl(jar,'Stored pulses',0,.052,0,.037,.037,.092,mat(spices[i],.89));
    cyl(jar,'Spice jar lid',0,.156,0,.039,.039,.021,stainless);
    a.ring(jar,'Lid edge',0,.147,0,.038,.0017,dark);
    box(jar,'Paper label',0,.066,.038,.041,.021,.0015,mat(0xe4d6ae,.79));
  }
}

function steelTin(p,x,y,z,r,h,a){
  const {turned,cyl,ring,stainless,aluminium,dark}=a;
  turned(p,'Brushed steel dabba',x,y,z,[[r*.88,0],[r*.98,.005],[r,.012],[r,h-.014],[r*.96,h-.009],[r*.96,h]],stainless);
  cyl(p,'Fitted lid',x,y+h+.002,z,r*1.028,r*1.028,.011,aluminium);
  ring(p,'Lid rolled edge',x,y+h-.004,z,r*1.026,.002,stainless);
  ring(p,'Base rolled edge',x,y+.009,z,r*.99,.0018,dark);
}

function wallRack(q,x,y,a) {
  const {group,rod,steel,stainless,turned,dark,aluminium,glass,enamel,ring}=a;
  const p=group(q,'Wall-mounted vessel rack',x,y,0);
  const w=.69,d=.255;
  const chrome=a.chrome;
  for(const X of [-w/2,w/2]){
    for(const Z of [.036,d]){
      rod(p,'Side upright',[X,0,Z],[X,.78,Z],.007,stainless);
    }
    for(const Y of [.035,.29,.63,.765]) rod(p,'Rack side',[X,Y,.035],[X,Y,d],.006,stainless);
  }
  for(const Y of [.035,.29,.63]){
    for(const Z of [.036,.085,.14,.197,d]) rod(p,'Rack shelf',[-w/2,Y,Z],[w/2,Y,Z],.004,stainless);
    rod(p,'Front edge',[-w/2,Y+.048,d],[w/2,Y+.048,d],.0045,stainless);
  }
  for(let i=0;i<7;i++){
    const xx=(i-3)*.068;
    const plate=turned(p,'Dinner plate',xx,.433,.143,[[0,0],[.066,0],[.096,.005],[.119,.022],[.129,.025],[.13,.028],[.125,.031],[.098,.018],[.065,.006],[0,.005]],i<4?enamel:aluminium,1,1,28);
    plate.rotation.z=Math.PI*.48;
    plate.rotation.y=.05*Math.sin(i);
  }
  for(let i=0;i<3;i++){
    const xx=(i-1)*.162;
    steelTin(p,xx,.636,.145,.064+.003*i,.108+i*.02,a);
    const tumbler=turned(p,'Upside-down steel tumbler',xx,.044,.146,[[.045,0],[.044,.007],[.031,.11],[.03,.112],[0,.114]],stainless,1,1,24);
    ring(p,'Tumbler rim',xx,.046,.146,.044,.002,aluminium);
  }
}

function pressureCooker(p,x,y,z,a){
  const {group,turned,cyl,rod,ring,box,stainless,aluminium,dark,rubber,ball}=a;
  const q=group(p,'Pressure cooker',x,y,z);
  turned(q,'Aluminium vessel',0,0,0,[[0,.001],[.088,.002],[.108,.014],[.118,.037],[.123,.116],[.12,.14],[.128,.145],[.128,.151],[.117,.153]],aluminium,1,1,48);
  ring(q,'Sealing ring',0,.15,0,.122,.004,dark);
  turned(q,'Pressure lid',0,.147,0,[[.125,0],[.12,.011],[.096,.019],[.05,.026],[0,.027]],stainless);
  cyl(q,'Valve stem',0,.188,0,.006,.007,.032,stainless);
  turned(q,'Regulator weight',0,.195,0,[[.015,0],[.019,.006],[.02,.026],[.015,.033],[0,.035]],rubber);
  cyl(q,'Safety valve',-.053,.174,0,.009,.009,.011,stainless);
  box(q,'Handle tang',.131,.117,0,.045,.016,.031,stainless,.003);
  box(q,'Bakelite body handle',.192,.104,0,.15,.027,.037,rubber,.009);
  box(q,'Locking upper handle',.191,.135,0,.155,.018,.035,dark,.006);
  ball(q,'Helper grip',-.133,.106,0,.035,.011,.024,rubber);
}

function gasStove(q,x,z,a){
  const {group,box,cyl,rod,ring,turned,stainless,aluminium,dark,rubber}=a;
  const p=group(q,'Two-burner tabletop gas stove',x,.905,z);
  for(const X of [-.31,.31]) for(const Z of [-.132,.132]) cyl(p,'Rubber foot',X,.018,Z,.019,.023,.036,rubber);
  box(p,'Brushed stainless cooktop',0,.064,0,.71,.074,.38,stainless,.012);
  for(const X of [-.192,.192]){
    turned(p,'Burner well',X,.101,0,[[0,0],[.065,0],[.083,.005],[.093,.01],[.096,.008]],dark);
    cyl(p,'Brass burner cap',X,.123,0,.053,.057,.017,aluminium);
    ring(p,'Burner ring',X,.122,0,.063,.005,dark);
    for(let i=0;i<4;i++){
      const t=i*Math.PI/2+.24,dx=Math.cos(t),dz=Math.sin(t);
      rod(p,'Pan support',[X+dx*.1,.104,dz*.1],[X+dx*.095,.143,dz*.095],.005,dark);
      rod(p,'Pan support finger',[X+dx*.095,.144,dz*.095],[X+dx*.052,.144,dz*.052],.005,dark);
    }
    const knob=cyl(p,'Gas knob',X,.075,.197,.024,.024,.023,rubber);knob.rotation.x=Math.PI/2;
    box(p,'Index mark',X,.084,.21,.003,.012,.002,aluminium);
  }
  pressureCooker(p,-.192,.15,0,a);
}

function refrigerator(q,a){
  const {box,mat,stainless,edge,rubber,group,railPull}=a;
  const shell=mat(0x8b8a84,.34,.65), face=mat(0xb4b1a7,.32,.71);
  box(q,'Compressor plinth',0,.045,.335,.64,.072,.61,rubber,.013);
  box(q,'Refrigerator case',0,.886,.34,.681,1.648,.667,shell,.021);
  for(const [y,h] of [[.38,.60],[1.21,.995]]){
    box(q,'Door gasket',0,y,.674,.657,h,.041,rubber,.012);
    box(q,'Brushed fridge door',0,y,.701,.666,h-.01,.067,face,.02);
  }
  railPull(q,-.265,1.24,.731,false,.55);
  railPull(q,-.265,.456,.731,false,.24);
  const colors=[0xd3b869,0x7e9878,0xb98c62].map(v=>mat(v,.87));
  for(let i=0;i<3;i++){
    const magnet=box(q,'Fridge keepsake',.106+i*.06,1.35+i*.019,.739,.054,.077,.004,colors[i]);
    magnet.rotation.z=(i-1)*.09;
    box(q,'Picture on keepsake',.106+i*.06,1.36+i*.019,.742,.033,.03,.0015,colors[(i+1)%3]);
  }
  plant(q,-.08,1.714,.27,.34,a,true);
}

function pumpBottle(q,x,y,z,h,a,color){
  const {group,turned,cyl,box,mat,enamel}=a;
  const g=group(q,'Pump bottle',x,y,z);
  g.scale.setScalar(h/.162);
  turned(g,'Bottle',0,0,0,[[.025,0],[.033,.007],[.034,.094],[.028,.109],[.012,.12],[.012,.128]],color);
  cyl(g,'Pump collar',0,.132,0,.016,.017,.009,enamel);
  cyl(g,'Pump stem',0,.145,0,.005,.005,.016,enamel);
  box(g,'Pump spout',0,.155,.012,.021,.01,.047,enamel,.003);
}

function utensils(q,x,z,a){
  const {group,turned,rod,ball,box,holes,stainless,dark,mat}=a;
  const p=group(q,'Utensil caddy',x,.905,z);
  turned(p,'Steel holder',0,0,0,[[.03,0],[.042,.007],[.041,.119],[.04,.122],[.036,.121],[.036,.114]],stainless);
  a.ring(p,'Holder rim',0,.12,0,.04,.002,stainless);
  for(let i=0;i<5;i++){
    const angle=i*2.39,dx=.059*Math.cos(angle),dz=.054*Math.sin(angle);
    const wood=i%3===1,M=wood?mat(0x865d37,.68):stainless;
    rod(p,'Spatula shaft',[dx*.15,.054,dz*.15],[dx,.2+(i%3)*.015,dz],.004,M);
    const spoon=ball(p,'Spatula head',dx,.216+(i%3)*.015,dz,wood?.022:.016,.032,.0045,M);
    spoon.rotation.y=angle;
  }
}

function socket(q,x,y,a) {
  const {box,cyl,mat,enamel,dark}=a;
  box(q,'Electrical faceplate',x,y,.026,.119,.078,.014,enamel,.004);
  for(const [dx,dy] of [[0,.015],[-.016,-.008],[.016,-.008]]){
    const cut=cyl(q,'Socket opening',x+dx,y+dy,.035,.0034,.0034,.0025,dark,10);cut.rotation.x=Math.PI/2;
  }
  box(q,'Rocker switch',x+.039,y,.035,.017,.035,.004,enamel);
}

// The water surface is transparent geometry. The moving droplets and expanding
// rings make the change in flow visible from the doorway and at basin height.
function waterFlow(parent,x,top,z,length,a,ctx,count=1) {
  const {T,group,mat,cyl,ring}=a;
  const g=group(parent,'Running water',x,top,z);
  g.userData.dynamic=true;g.visible=false;
  const water=mat(0xaed9dd,.12,.17,{transparent:true,opacity:count===1?.62:.57,depthWrite:false});
  const radii=[];
  for(let i=0;i<count;i++){
    const theta=i*2.4,rr=count===1?0:.04*Math.sqrt(i/count);
    const sx=rr*Math.cos(theta),sz=rr*Math.sin(theta);
    const r=count===1?.0045:.0019;
    const stream=cyl(g,'Water stream',sx,-length*.49,sz,r,r*.67,length*.98,water,6);
    stream.castShadow=false;
    if(count>1) stream.rotation.z=sx*.42;
  }
  const splash=mat(0xd3e3dd,.3,.11,{transparent:true,opacity:.48,depthWrite:false});
  for(let i=0;i<3;i++){
    const rr=ring(g,'Water ripple',0,-length+.001*i,0,.022,.0015,splash);
    rr.castShadow=false; rr.receiveShadow=false;radii.push(rr);
  }
  let elapsed=0;
  ctx.updates.push(dt=>{
    if(!g.visible)return;
    elapsed+=dt;
    for(let i=0;i<3;i++){
      const phase=(elapsed*1.48+i/3)%1;
      radii[i].scale.setScalar(.3+phase*(count===1?1.45:3.8));
      radii[i].visible=phase<.83;
    }
  });
  return g;
}

function buildKitchen(a,ctx){
  const {scene,solid,action}=ctx;
  const {group,box,mat,backTile,grey,stainless,cream,railPull,cloth}=a;
  const south=group(scene,'Kitchen • sink wall',2.5,0,9.915);
  south.rotation.y=Math.PI;
  const east=group(scene,'Kitchen • stove wall',4.912,0,8.146);
  east.rotation.y=-Math.PI/2;
  const wallWidth=4.80, extent=wallWidth/2;
  cabinetRun(south,wallWidth,a);
  const lever=sinkCounter(south,wallWidth,.5,a);
  solid('kitchen-sink-cabinet',2.5,.45,9.61,wallWidth,.9,.65);
  const sideWidth=2.22;
  cabinetRun(east,sideWidth,a,{drawers:true});
  box(east,'Polished granite counter',0,.882,.325,sideWidth,.046,.65,a.m.granite,.006);
  solid('kitchen-stove-cabinet',4.60,.45,8.146,.65,.90,sideWidth);
  // The bottom and two side fields surround the window, retaining its opening.
  const tileBands=[
    [0,.905,wallWidth,.239],[-1.36,1.144,2.08,.56],[1.87,1.144,1.06,.56]
  ];
  for(const [X,Y,W,H] of tileBands) backTile(group(south,'Sink backsplash',X),W,H,Y,.153,.153);
  backTile(east,sideWidth,.76,.905,.153,.153);
  for(const y of [1.635,2.302])
    cabinetRun(group(east,'Overhead cabinets'),sideWidth,a,{upper:true,y,depth:.344});
  for(const y of [1.64,2.307])
    cabinetRun(group(south,'Window-side cupboard',1.89),.94,a,{upper:true,y,depth:.33});
  wallRack(south,-.88,1.50,a);
  // The wall is behind the projecting rack. Keep the shoulder camera on the
  // room side of the steel rails when Ari bends to the kitchen floor.
  solid('kitchen-vessel-rack',3.38,1.895,9.78,.705,.80,.27);
  spiceRack(south,-.93,.23,a);
  steelTin(east,.65,.905,.245,.065,.129,a);
  steelTin(east,.82,.905,.245,.060,.143,a);
  steelTin(east,.96,.905,.236,.059,.153,a);
  utensils(east,.47,.19,a);
  gasStove(east,-.27,.35,a);
  plant(south,.05,1.155,.107,.26,a);
  // A small sill extends the kitchen window's interior ledge below the plant.
  box(south,'Granite sill',.5,1.142,.081,1.61,.025,.161,a.m.granite,.002);
  pumpBottle(south,.84,.906,.16,.144,a,mat(0x9fb789,.42));
  socket(east,-.85,1.23,a);
  railPull(south,1.12,.765,.625,true,.28);
  cloth(south,'Red check cotton tea towel',1.12,.57,.663,.228,.39,teaTowelMaterial(a.T));
  const matting=box(south,'Woven sink mat',.5,.009,1.044,.94,.016,.47,a.k.fabric(0x958365),.006);
  matting.receiveShadow=true;
  const west=group(scene,'Refrigerator',.09,0,7.63);
  west.rotation.y=Math.PI/2;
  refrigerator(west,a);
  solid('kitchen-fridge',.44,.86,7.63,.72,1.72,.69);
  const flow=waterFlow(south,.5,1.083,.264,.295,a,ctx);
  action({id:'kitchen-tap',x:2,z:9.5,radius:1.38,kind:'toggle',initial:false,
    reachTarget:{x:1.95,y:1.037,z:9.611},approach:{x:1.95,z:9.04},
    label:on=>on?'Turn off the kitchen tap':'Run the kitchen tap',onChange:on=>{flow.visible=on;lever.rotation.x=on?-.28:0;}});
}

function toilet(q,a){
  const {box,group,turned,cyl,ring,ball,tube,chrome,stainless,rubber,dark,enamel,mat}=a;
  turned(q,'Ceramic toilet pedestal',0,.002,.333,[[.132,0],[.14,.008],[.135,.046],[.101,.117],[.101,.164],[.132,.216],[.168,.248],[.169,.27]],enamel,1,1.28,44);
  turned(q,'WC bowl',0,.208,.333,[[.091,0],[.126,.021],[.159,.060],[.182,.108],[.183,.153],[.175,.164],[.156,.164]],enamel,1,1.41,48);
  const lidMat=mat(0xf5f2e8,.20);
  const ringMesh=ring(q,'WC seat rim',0,.383,.343,.166,.012,lidMat);ringMesh.scale.set(1,1.44,1);
  ball(q,'Closed WC lid',0,.395,.345,.183,.023,.252,lidMat);
  for(const X of [-.096,.096])box(q,'Lid hinge',X,.391,.158,.045,.017,.037,chrome,.005);
  box(q,'Cistern',0,.579,.116,.356,.325,.179,enamel,.034);
  box(q,'Cistern lid',0,.747,.118,.370,.031,.195,lidMat,.013);
  cyl(q,'Dual flush button',0,.766,.121,.029,.029,.007,chrome);
  box(q,'Flush button divider',0,.77,.121,.002,.001,.047,dark);
  // Flexible health faucet hose, looped from the wall stop to the handpiece.
  tube(q,'Health faucet hose',[[-.278,.265,.044],[-.286,.175,.122],[-.254,.101,.182],[-.228,.083,.202],[-.211,.168,.175],[-.247,.487,.09],[-.262,.692,.063]],.0062,stainless,32);
  rodFittings();
  function rodFittings(){
    a.rod(q,'Wall stop',[-.278,.265,.008],[-.278,.265,.068],.018,chrome);
    a.rod(q,'Rinse sprayer',[-.262,.681,.063],[-.262,.778,.057],.012,chrome);
    a.rod(q,'Rinse sprayer head',[-.262,.777,.057],[-.262,.782,.093],.015,chrome);
  }
}

// Project the bathroom and its animated occupant into the physical mirror plane.
// The oblique near plane discards the bedroom behind the mirror wall.
function addBathroomMirror(parent,a) {
  const {T}=a;
  const target=new T.WebGLRenderTarget(448,512,{
    minFilter:T.LinearFilter,magFilter:T.LinearFilter,depthBuffer:true,generateMipmaps:false
  });
  const projection=new T.Matrix4(), reflectedCamera=new T.PerspectiveCamera();
  const shader=new T.ShaderMaterial({
    uniforms:{mirrorMap:{value:target.texture},reflectionProjection:{value:projection}},
    vertexShader:`uniform mat4 reflectionProjection;
      varying vec4 mirrorCoord;
      void main(){
        vec4 world=modelMatrix*vec4(position,1.0);
        mirrorCoord=reflectionProjection*world;
        gl_Position=projectionMatrix*viewMatrix*world;
      }`,
    fragmentShader:`uniform sampler2D mirrorMap;
      varying vec4 mirrorCoord;
      void main(){
        vec2 uv=mirrorCoord.xy/mirrorCoord.w*.5+.5;
        vec3 reflection=texture2D(mirrorMap,clamp(uv,0.,1.)).rgb;
        gl_FragColor=vec4(reflection*vec3(.946,.971,.953)+vec3(.006),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const surface=a.mesh(parent,'Silver-backed wall mirror',new T.PlaneGeometry(.536,.637),shader,0,1.494,.064);
  surface.userData.dynamic=true;
  surface.receiveShadow=surface.castShadow=false;
  const eye=new T.Vector3(),forward=new T.Vector3(),up=new T.Vector3(),point=new T.Vector3(),normal=new T.Vector3();
  const plane=new T.Plane(),clip=new T.Vector4(),q=new T.Vector4();
  let lastRefresh=-Infinity;
  surface.onBeforeRender=(renderer,scene,camera)=>{
    if(!camera.isPerspectiveCamera || camera===reflectedCamera || camera.userData.reflectionPass) return;
    eye.setFromMatrixPosition(camera.matrixWorld);
    if(eye.x<4.94 || eye.x>9.23 || eye.z<4.37 || eye.z>6.9) return;
    point.setFromMatrixPosition(surface.matrixWorld);
    normal.set(0,0,1).transformDirection(surface.matrixWorld);
    plane.setFromNormalAndCoplanarPoint(normal,point);
    const distance=plane.distanceToPoint(eye);
    if(distance<.014 || performance.now()-lastRefresh<33) return;
    lastRefresh=performance.now();
    camera.getWorldDirection(forward).reflect(normal);
    up.set(0,1,0).transformDirection(camera.matrixWorld).reflect(normal);
    reflectedCamera.position.copy(eye).addScaledVector(normal,-2*distance);
    reflectedCamera.up.copy(up);
    reflectedCamera.lookAt(forward.add(reflectedCamera.position));
    reflectedCamera.near=camera.near;
    reflectedCamera.far=camera.far;
    reflectedCamera.layers.mask=camera.layers.mask; reflectedCamera.layers.enable(1);
    reflectedCamera.updateMatrixWorld(true);
    reflectedCamera.projectionMatrix.copy(camera.projectionMatrix);
    projection.multiplyMatrices(reflectedCamera.projectionMatrix,reflectedCamera.matrixWorldInverse);
    plane.applyMatrix4(reflectedCamera.matrixWorldInverse);
    clip.set(plane.normal.x,plane.normal.y,plane.normal.z,plane.constant);
    const e=reflectedCamera.projectionMatrix.elements;
    q.set((Math.sign(clip.x)+e[8])/e[0],(Math.sign(clip.y)+e[9])/e[5],-1,(1+e[10])/e[14]);
    clip.multiplyScalar(2/clip.dot(q));
    e[2]=clip.x; e[6]=clip.y; e[10]=clip.z+1-.0008; e[14]=clip.w;
    reflectedCamera.projectionMatrixInverse.copy(reflectedCamera.projectionMatrix).invert();
    const previous=renderer.getRenderTarget(),xr=renderer.xr.enabled,autoShadow=renderer.shadowMap.autoUpdate;
    surface.visible=false;renderer.xr.enabled=false;renderer.shadowMap.autoUpdate=false;
    try {
      renderer.setRenderTarget(target);
      renderer.state.buffers.depth.setMask(true);
      if(!renderer.autoClear) renderer.clear();
      renderer.render(scene,reflectedCamera);
    } finally {
      surface.visible=true;renderer.setRenderTarget(previous);
      renderer.xr.enabled=xr;renderer.shadowMap.autoUpdate=autoShadow;
      if(camera.viewport) renderer.state.viewport(camera.viewport);
    }
  };
}

function bathroomBasin(q,a){
  const {box,group,turned,cyl,tube,ball,ring,mat,stainless,dark,enamel,chrome}=a;
  // An open wall-hung vitreous china bowl, including its underside and trap.
  const profile=[[.055,-.181],[.119,-.156],[.177,-.102],[.214,-.04],[.224,-.011],[.224,.002],[.216,.009],[.202,.007],[.185,-.012],[.15,-.054],[.093,-.098],[.024,-.12]];
  const bowl=turned(q,'Wall-mounted porcelain basin',0,.826,.228,profile,enamel,1.23,.79,56);
  bowl.material.side=a.T.DoubleSide;
  box(q,'Basin tap deck',0,.810,.079,.444,.049,.142,enamel,.021);
  cyl(q,'Basin drain',0,.711,.228,.027,.029,.005,stainless);
  a.holes(q,0,.715,.228,.015,dark,6);
  tube(q,'Exposed P-trap',[[0,.655,.222],[0,.5,.222],[0,.465,.208],[0,.455,.165],[0,.473,.113],[0,.496,.085],[0,.49,.025]],.019,stainless,23);
  ring(q,'Trap collar',0,.6,.22,.021,.003,chrome);
  const lever=faucet(q,0,.837,.082,a,false);
  pumpBottle(q,-.171,.837,.082,.127,a,mat(0xe8dbc8,.24));
  const cup=group(q,'Toothbrush tumbler',.316,.865,.077);
  a.rod(cup,'Wall holder',[0,0,-.067],[0,0,0],.011,chrome);
  ring(cup,'Chrome cup ring',0,.018,0,.045,.004,chrome);
  turned(cup,'Ceramic beaker',0,-.007,0,[[.029,0],[.039,.007],[.042,.092],[.042,.096],[.037,.095],[.035,.077]],enamel);
  for(const [dx,col] of [[-.014,0x5494a3],[.017,0xb86f62]]){
    const M=mat(col,.49);
    a.rod(cup,'Toothbrush handle',[dx,.06,0],[dx*1.5,.162,0],.004,M);
    box(cup,'Toothbrush bristles',dx*1.53,.165,0,.011,.018,.007,enamel,.002);
  }
  box(q,'Bevelled mirror frame',0,1.494,.046,.56,.663,.032,stainless,.01);
  addBathroomMirror(q,a);
  return lever;
}

function bucket(q,x,z,a,offset=.08) {
  const {turned,group,mat,tube,rod,ring}=a;
  const p=group(q,'Bucket and mug',x,offset,z),plastic=mat(0xa5a093,.49),pink=mat(0xd99595,.39);
  turned(p,'Bath bucket',0,0,0,[[.106,0],[.115,.005],[.142,.238],[.147,.245],[.148,.255],[.139,.256],[.135,.249],[.109,.015],[0,.012]],plastic,1,1,40);
  tube(p,'Plastic carry handle',[[-.139,.21,0],[-.135,.265,.016],[-.063,.348,.057],[.04,.351,.068],[.122,.291,.025],[.142,.212,0]],.006,plastic,18);
  const mug=group(p,'Pink bath mug',.137,.184,.055);mug.rotation.z=-.42;
  turned(mug,'Dipper cup',0,0,0,[[.047,0],[.05,.005],[.064,.105],[.062,.11],[.058,.108],[.046,.01],[0,.01]],pink,1,1,28);
  tube(mug,'Dipper handle',[[-.058,.093,0],[-.091,.115,0],[-.096,.073,0],[-.066,.036,0]],.006,pink,12);
}

function buildBathroom(a,ctx){
  const {scene,solid,action}=ctx;
  const {group,box,mat,rod,tube,mesh,cyl,ring,turned,chrome,stainless,dark,slate,enamel}=a;
  const wall=group(scene,'Bathroom • plumbing wall',0,0,4.482);
  const basin=group(wall,'Hand basin',5.975);
  const basinLever=bathroomBasin(basin,a);
  solid('bathroom-basin',5.975,.51,4.68,.61,1.01,.44);
  const wc=group(wall,'Water closet',7.06);
  toilet(wc,a);
  solid('bathroom-toilet',7.06,.36,4.80,.405,.72,.65);
  const basinFlow=waterFlow(basin,0,.896,.18,.166,a,ctx);
  action({id:'basin-tap',x:5.975,z:4.79,radius:1.16,kind:'toggle',initial:false,
    reachTarget:{x:5.975,y:.947,z:4.615},approach:{x:6.22,z:5.16},
    label:on=>on?'Turn off the basin tap':'Run the basin tap',onChange:on=>{basinFlow.visible=on;basinLever.rotation.x=on?-.30:0;}});
  const xmin=8.02,xmax=9.10,zmin=4.49,zmax=6.71,w=xmax-xmin,d=zmax-zmin;
  box(scene,'Raised shower bed',(xmin+xmax)/2,.033,(zmin+zmax)/2,w,.066,d,a.grout,.003);
  solid('shower-tray',(xmin+xmax)/2,.04,(zmin+zmax)/2,w,.08,d);
  const shades=[0x6c6961,0x68665f,0x726e65].map(color=>mat(color,.69));
  const tx=3,tz=6;
  for(let i=0;i<tx;i++)for(let j=0;j<tz;j++)
    box(scene,'Slate shower tile',xmin+(i+.5)*w/tx,.072,zmin+(j+.5)*d/tz,w/tx-.003,.012,d/tz-.003,shades[(i*7+j*11)%3],.001);
  box(scene,'Shower threshold',xmin+.026,.085,(zmin+zmax)/2,.051,.024,d,slate,.003);
  const shower=group(wall,'Shower fittings',8.6);
  function flange(p,x,y,z,r) { const disk=cyl(p,'Wall flange',x,y,z,r,r,.012,chrome);disk.rotation.x=Math.PI/2; }
  flange(shower,0,1.99,.024,.042);
  tube(shower,'Shower arm',[[0,1.99,.028],[0,1.99,.167],[0,1.991,.248],[0,1.974,.281],[0,1.927,.311]],.012,chrome,18);
  const head=group(shower,'Rose',0,1.918,.313);head.rotation.x=-.24;
  turned(head,'Shower rose',0,0,0,[[.013,.036],[.028,.023],[.059,.004],[.063,-.008],[.06,-.013],[0,-.014]],chrome);
  cyl(head,'Nozzle plate',0,-.013,0,.056,.055,.004,stainless);
  a.holes(head,0,-.016,0,.042,dark,18);
  const showerHandles=[];
  for(const x of [-.087,.087]){
    flange(shower,x,.886,.022,.036);
    rod(shower,'Mixer union',[x,.886,.032],[x,.886,.109],.015,chrome);
    rod(shower,'Knob stem',[x,.884,.096],[x,.884,.143],.024,chrome);
    const knob=group(shower,'Mixer handle',x,.884,.144);
    knob.userData.dynamic=true;
    rod(knob,'Cross handle',[-.029,0,0],[.029,0,0],.0065,chrome);
    rod(knob,'Cross handle',[0,-.027,0],[0,.027,0],.0065,chrome);
    showerHandles.push(knob);
  }
  rod(shower,'Mixer bridge',[-.087,.886,.101],[.087,.886,.101],.023,chrome);
  tube(shower,'Bucket spout',[[0,.88,.104],[0,.85,.133],[0,.85,.202],[0,.835,.216]],.012,chrome,12);
  const spray=waterFlow(shower,0,1.895,.317,1.810,a,ctx,13);
  action({id:'shower',x:8.59,z:4.91,radius:1.18,kind:'toggle',initial:false,
    reachTarget:{x:8.513,y:.884,z:4.626},approach:{x:8.49,z:5.22,y:.08},
    label:on=>on?'Turn off the shower':'Run the shower',onChange:on=>{spray.visible=on;showerHandles[0].rotation.z=on?-.64:0;}});
  bucket(scene,8.89,5.17,a);
  solid('shower-bucket',8.89,.208,5.17,.3,.26,.29);
  const drain=group(scene,'Floor waste',8.91,.082,6.34);
  box(drain,'Drain plate',0,.002,0,.122,.005,.122,stainless,.003);
  cyl(drain,'Drain recess',0,.005,0,.045,.046,.004,dark);
  for(let i=-3;i<=3;i++){
    const xx=i*.011,half=Math.sqrt(.044*.044-xx*xx);
    rod(drain,'Drain bars',[xx,.008,-half],[xx,.008,half],.0024,stainless);
  }
  const south=group(scene,'Bathroom towel rail',6.34,0,6.699);south.rotation.y=Math.PI;
  for(const xx of [-.27,.27]){
    flange(south,xx,1.405,.009,.032);
    rod(south,'Towel rail bracket',[xx,1.405,.012],[xx,1.405,.094],.011,chrome);
  }
  rod(south,'Towel rail',[-.277,1.405,.094],[.277,1.405,.094],.009,chrome);
  a.cloth(south,'Cotton bath towel',-.026,1.17,.108,.379,.481,a.k.fabric(0xc2b097));
  const ledge=group(scene,'Shower shelf',8.917,1.14,4.64);
  box(ledge,'Corner shelf',0,0,0,.30,.023,.197,stainless,.004);
  const bottleColors=[0x69958b,0x507683,0xd8cec0];
  for(let i=0;i<3;i++){
    const xx=(i-1)*.079, h=.148+i*.014,C=mat(bottleColors[i],.4);
    turned(ledge,'Shampoo bottle',xx,.014,0,[[.023,0],[.029,.005],[.029,h*.72],[.014,h*.82],[.013,h*.93]],C);
    cyl(ledge,'Flip cap',xx,.014+h*.95,0,.015,.015,.016,enamel);
    box(ledge,'Bottle label',xx,.014+h*.43,.028,.034,.035,.0015,enamel);
  }
  socket(south,.80,1.32,a);
}

export function buildWetrooms(ctx){
  const a=fixtureTools(ctx.THREE,ctx.kit);
  buildKitchen(a,ctx);
  buildBathroom(a,ctx);
}
