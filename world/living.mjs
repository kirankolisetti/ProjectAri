import {fixtureControl} from './fixture-control.mjs';
import {createSeatSupport, upholsteryGeometry} from './soft-seats.mjs';
// Furniture dimensions use metres. Photos sampled from the supplied Hyderabad flat references.
export function buildLiving({THREE: T, kit, scene, solid, action, simulation}) {
  const {box, cyl, group, mat, rod, shadow, m} = kit;
  const loader = new T.TextureLoader();
  const photographed = (file, repeatX, repeatY, roughness = .78, bumpScale = 0) => {
    const texture = loader.load(new URL('./furnishings/' + file + '.jpg', import.meta.url).href);
    texture.colorSpace = T.SRGBColorSpace;
    texture.wrapS = texture.wrapT = T.MirroredRepeatWrapping;
    texture.repeat.set(repeatX, repeatY);
    texture.anisotropy = 4;
    return new T.MeshStandardMaterial({
      map: texture, roughness, bumpMap: bumpScale ? texture : null, bumpScale
    });
  };
  const walnut = photographed('walnut', 1.1, 1.1, .42);
  const oak = photographed('wardrobe', 1, 1.6, .48);
  const blue = photographed('sofa-weave', 3, 3, .92, .0021);
  // Fine thread geometry is contained in these image crops, preserving its colour at grazing angles.
  const flax = photographed('pillow-linen', 3.5, 3.5, .95, .0014);
  const quilt = photographed('printed-cotton', 4, 6, .91, .0017);
  quilt.color.setRGB(.82,.91,.79);
  const reed = photographed('basket', 3.5, 2, .9, .002);
  const placemat = photographed('woven-mat', 2, 3.3, .96, .0016);
  const welt = mat(0x53606a,.94);
  const pearl = mat(0xe7d9b7,.9);
  const brass = m.brass, steel = m.steel;
  const bookPaper = mat(0xc6b797,.98);
  const bindings = [mat(0x596a60), mat(0x94754e), mat(0x524845), mat(0x657079)];
  const root = group(scene,'Hall and bedroom furnishings');
  const local = (parent,name,x,z,yaw=0) => {
    const g=group(parent,name,x,0,z); g.rotation.y=yaw; return g;
  };
  function surface(parent,name,x,y,z,w,h,material,yaw=0) {
    const g = new T.Mesh(new T.PlaneGeometry(w,h),material);
    g.name=name; g.position.set(x,y,z); g.rotation.y=yaw; g.receiveShadow=true;
    parent.add(g); return g;
  }
  function materialMesh(parent,name,geometry,material) {
    const mesh = new T.Mesh(geometry,material);
    mesh.name=name; mesh.castShadow=mesh.receiveShadow=true; parent.add(mesh); return mesh;
  }
  const signedPow = (v,e)=>Math.abs(v)<1e-8 ? 0 : Math.sign(v)*Math.pow(Math.abs(v),e);
  // A sewn cushion has a bowed face with a pinched edge and visible piping.
  function cushion(parent,name,w,h,d,squareness,material,piping) {
    const holder=group(parent,name);
    const e=2/squareness, rows=18, cols=48, pos=[],uv=[],idx=[];
    for(let j=0;j<=rows;j++){
      const lat=(j/rows-.5)*Math.PI;
      const ring=signedPow(Math.cos(lat),e);
      for(let i=0;i<=cols;i++){
        const lon=i/cols*Math.PI*2;
        const x=ring*signedPow(Math.cos(lon),e);
        const y=signedPow(Math.sin(lat),e);
        const z=ring*signedPow(Math.sin(lon),e);
        const tuck=Math.exp(-Math.pow((Math.abs(x)-.84)/.095,2))*.019*Math.cos(4*lat);
        pos.push(x*w/2, y*h/2*(1-tuck), z*d/2*(1-tuck));
        uv.push(i/cols,j/rows);
        if(i<cols && j<rows){
          const a=j*(cols+1)+i,b=a+cols+1;
          idx.push(a,b,a+1,a+1,b,b+1);
        }
      }
    }
    const geometry=new T.BufferGeometry();
    geometry.setAttribute('position',new T.Float32BufferAttribute(pos,3));
    geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    geometry.setIndex(idx); geometry.computeVertexNormals();
    materialMesh(holder,'Upholstered cover',geometry,material);
    if(piping){
      const points=[];
      for(let i=0;i<80;i++){
        const a=i/80*2*Math.PI;
        points.push(new T.Vector3(signedPow(Math.cos(a),e)*w*.502,0,signedPow(Math.sin(a),e)*d*.502));
      }
      const path=new T.CatmullRomCurve3(points,true);
      materialMesh(holder,'Sewn welt',new T.TubeGeometry(path,84,.0025,5,true),piping);
    }
    return holder;
  }
  function book(parent,x,y,z,w,d,i,yaw=0){
    const g=group(parent,'Book',x,y,z); g.rotation.y=yaw;
    box(g,'Leaves',0,.013,0,w-.007,.023,d-.004,bookPaper);
    box(g,'Binding',0,.001,0,w,.003,d,bindings[i%4]);
    box(g,'Cover',0,.026,0,w,.003,d,bindings[i%4]);
    box(g,'Spine',-w/2,.013,0,.005,.026,d,bindings[i%4]);
  }
  function lowBasket(parent,x,y,z,w,h,d) {
    box(parent,'Woven cane basket',x,y+h/2,z,w,h,d,reed,.009);
    box(parent,'Basket rim',x,y+h-.006,z,w+.007,.012,d+.007,reed,.004);
    box(parent,'Open basket interior',x,y+h+.001,z,w-.018,.003,d-.018,mat(0x50412a));
  }
  function plant(parent,x,y,z,size,potMaterial=m.ceramic,trailing=false){
    const g=group(parent,'Potted money plant',x,y,z); g.scale.setScalar(size);
    cyl(g,'Pot',0,.079,0,.102,.071,.158,potMaterial,32);
    cyl(g,'Glazed rim',0,.149,0,.105,.104,.019,potMaterial,32);
    cyl(g,'Potting soil',0,.16,0,.091,.09,.005,m.soil,28);
    const leafCols=[0x618636,0x749432,0x688b37,0x8ca743].map(c=>{
      const a=mat(c,.54); a.side=T.DoubleSide; return a;
    });
    const stemMat=mat(0x617131,.8);
    for(let i=0;i<(trailing?19:13);i++){
      const angle=i*2.39996, turn=i%5/5, spread=.095+turn*.095;
      const low=trailing&&i>12;
      const end=[Math.sin(angle)*spread,.24+(1-turn)*.14-(low?.16+turn*.17:0),Math.cos(angle)*spread];
      const joint=[end[0]*.53,.21+(low?.005:.025),end[2]*.53];
      rod(g,'Petiole',[0,.15,0],joint,.0027,stemMat);
      rod(g,'Petiole bend',joint,end,.0024,stemMat);
      const leaf=new T.BufferGeometry(), p=[],ix=[], u=[];
      const length=.105+turn*.047;
      for(let t=0;t<=9;t++){
        const v=t/9;
        const half=Math.pow(Math.max(0,Math.sin(Math.PI*Math.pow(v,.72))),.85)*length*.36;
        for(let k=-1;k<=1;k++){
          const up=.025*Math.sin(v*Math.PI)-.046*v*v-Math.abs(k)*.011*Math.sin(v*Math.PI);
          p.push(k*half,up,v*length);u.push((k+1)/2,v);
        }
        if(t<9)for(let k=0;k<2;k++){
          const a=t*3+k;ix.push(a,a+3,a+1,a+1,a+3,a+4);
        }
      }
      leaf.setAttribute('position',new T.Float32BufferAttribute(p,3));
      leaf.setAttribute('uv',new T.Float32BufferAttribute(u,2));leaf.setIndex(ix);leaf.computeVertexNormals();
      const blade=materialMesh(g,'Curled heart leaf',leaf,leafCols[i%4]);
      blade.position.set(...end);blade.rotation.y=angle;blade.rotation.x=low?.78:.14+turn*.27;
    }
    return g;
  }
  function print(parent,x,y,z,file,w,h,yaw=0){
    const g=group(parent,'Framed print',x,y,z);g.rotation.y=yaw;
    box(g,'Timber frame',0,0,0,w,h,.031,walnut,.003);
    box(g,'Ivory mount',0,0,.016,w-.028,h-.028,.005,pearl);
    surface(g,'Print on paper',0,0,.020,w-.078,h-.081,photographed(file,1,1,.96));
  }
  function legs(g,y,width,depth,height,material,thick) {
    for(const x of [-1,1])for(const z of [-1,1])
      box(g,'Timber leg',x*width/2,y+height/2,z*depth/2,thick,height,thick,material,.003);
  }

  const sofaSupport=createSeatSupport('sofa'), bedSupport=createSeatSupport('bed');
  function foamCollider(id,x,z,width,length,top,support) {
    // Retain the navigation envelope; separate contact tiles follow the soft top.
    for(let i=0;i<5;i++)for(let j=0;j<7;j++){
      const w=width/5,d=length/7;
      const tile=simulation.addBox({id:id+'-foam-'+i+'-'+j, x:x+(i-2)*w,z:z+(j-3)*d,
        y:top-.075,w,h:.15,d,blocksPlayer:false,blocksCamera:false});
      support.addCollider(tile,top);
    }
  }
  const sofa = local(root,'Three-seat indigo sofa',.565,2.42,Math.PI*.5);
  legs(sofa,0,2.04,.63,.15,walnut,.065);
  box(sofa,'Lower upholstered rail',0,.23,-.012,2.37,.255,.816,blue,.045);
  box(sofa,'Upholstered back',0,.565,-.365,2.31,.64,.17,blue,.048);
  for(const side of [-1,1]){
    box(sofa,'Padded arm',side*1.115,.45,.008,.18,.47,.87,blue,.055);
  }
  for(let i=0;i<3;i++){
    const x=(i-1)*.683;
    const seat=cushion(sofa,'Separate seat cushion',.691,.162,.675,7,blue,welt);
    seat.position.set(x,.402,.052);
    const back=cushion(sofa,'Sloped back cushion',.702,.194,.542,5.4,blue,welt);
    back.position.set(x,.69,-.078);back.rotation.x=-1.73;
    for(const [pad,type,w,h,d,n] of [[seat,'top',.691,.162,.675,7],[back,'back',.702,.194,.542,5.4]]){
      const cover=pad.getObjectByName('Upholstered cover');
      cover.geometry.dispose();cover.geometry=upholsteryGeometry(w,h,d,n);
      for(const part of pad.children)sofaSupport.bind(part,type);
    }
  }
  for(const side of [-1,1]){
    const p=cushion(sofa,'Loose linen throw pillow',.408,.135,.396,3.5,flax,pearl);
    p.position.set(side*.812,.625,-.029); p.rotation.set(-1.9,side*.12,side*.09,'YXZ');
  }
  shadow(root,.60,2.42,1.2,2.65,.009,.28);
  const sofaHull=solid('sofa',.565,.42,2.42,.90,.84,2.42);
  sofaHull.blocksProps=false;
  foamCollider('sofa',.617,2.42,.675,2.05,.483,sofaSupport);
  for(const sign of [-1,1])simulation.addBox({id:'sofa-arm-'+sign,x:.57,y:.47,z:2.42+sign*1.115,w:.85,h:.43,d:.18,blocksPlayer:false});
  simulation.addBox({id:'sofa-back',x:.24,y:.57,z:2.42,w:.23,h:.65,d:2.30,blocksPlayer:false});
  action({id:'sofa',kind:'seat',label:'Sit on sofa',x:1.27,z:2.69,radius:.82,
    support:sofaSupport,seatHeight:.48,frontEdge:{x:sofaHull.x+sofaHull.w/2,z:2.69},
    seat:{x:.90,z:2.69,yaw:Math.PI/2},approach:{x:1.286,z:2.69}});

  const coffee=local(root,'Sheesham coffee table',1.98,2.41,Math.PI/2);
  box(coffee,'Varnished top',0,.404,0,1.17,.044,.563,walnut,.009);
  box(coffee,'Lower shelf',0,.124,0,1.11,.026,.53,walnut,.005);
  legs(coffee,0,1.10,.489,.397,walnut,.047);
  box(coffee,'Front apron',0,.354,.24,1.10,.058,.026,walnut);
  box(coffee,'Back apron',0,.354,-.24,1.10,.058,.026,walnut);
  lowBasket(coffee,-.28,.138,0,.39,.145,.365);
  [0,1,2].forEach(i=>book(coffee,.285,.139+i*.028,-.002,.295,.206,i,.025-i*.035));
  shadow(root,1.98,2.41,.80,1.38,.009,.22);
  solid('coffee-table',1.98,.213,2.41,.563,.426,1.17);

  const consoleGroup=local(root,'TV cabinet and television',4.70,1.63,-Math.PI/2);
  legs(consoleGroup,0,1.54,.323,.078,walnut,.048);
  box(consoleGroup,'Carcase',0,.283,0,1.66,.418,.398,walnut,.009);
  box(consoleGroup,'Top',0,.493,0,1.69,.025,.41,walnut,.004);
  box(consoleGroup,'Cabinet front',0,.29,.208,1.59,.375,.017,walnut,.003);
  box(consoleGroup,'Shadow inside shelf',0,.379,.220,.70,.133,.003,mat(0x31241c));
  box(consoleGroup,'Slide out drawer',0,.22,.226,.70,.157,.016,walnut,.003);
  for(const side of [-1,1]) {
    box(consoleGroup,'Hinged door',side*.58,.29,.226,.437,.372,.017,walnut,.003);
    box(consoleGroup,'Cabinet handle',side*.395,.292,.246,.008,.067,.011,steel,.002);
  }
  box(consoleGroup,'Drawer pull',0,.265,.247,.112,.008,.014,steel,.003);
  book(consoleGroup,-.105,.322,.215,.235,.099,0,.004);
  book(consoleGroup,-.118,.35,.208,.234,.095,2,0);
  box(consoleGroup,'TV foot',0,.517,0,.37,.018,.148,m.black,.006);
  box(consoleGroup,'TV pedestal',0,.558,0,.075,.09,.049,m.black);
  box(consoleGroup,'Thin television bezel',0,.925,-.002,1.109,.65,.043,m.black,.009);
  const offMaterial=photographed('tv-glass',1,1,.20);
  const glass=surface(consoleGroup,'Television screen',0,.925,.021,1.085,.614,offMaterial);
  glass.userData.dynamic=true;
  const screenCanvas=document.createElement('canvas');screenCanvas.width=768;screenCanvas.height=432;
  const c=screenCanvas.getContext('2d');
  const wash=c.createLinearGradient(0,0,768,432);wash.addColorStop(0,'#285563');wash.addColorStop(.55,'#427a7d');wash.addColorStop(1,'#d3b38b');c.fillStyle=wash;c.fillRect(0,0,768,432);
  c.fillStyle='#f5d1a0';c.beginPath();c.arc(605,124,62,0,Math.PI*2);c.fill();
  for(let i=0;i<12;i++){
    const x=310+i*44, v=20+40*(.5+.5*Math.sin(8*i));
    c.fillStyle=i%2?'#406363':'#365652';c.fillRect(x,288-v,49,v+70);
    c.beginPath();c.arc(x+23,288-v,20,Math.PI,2*Math.PI);c.fill();c.fillRect(x+21,256-v,3,16);
  }
  c.fillStyle='#f8f1d9';c.font='bold 26px sans-serif';c.fillText('HYDERABAD',43,77);
  c.font='52px Georgia,serif';c.fillText('Morning Raaga',40,203);
  c.font='24px sans-serif';c.fillText('సుప్రభాతం',44,251);
  c.fillStyle='#d1b58b';c.fillRect(0,372,768,60);c.fillStyle='#193e43';c.font='21px sans-serif';c.fillText('CULTURE     •     LOCAL MUSIC     •     HYDERABAD',39,411);
  const onTexture=new T.CanvasTexture(screenCanvas);onTexture.colorSpace=T.SRGBColorSpace;
  const onMaterial=new T.MeshBasicMaterial({map:onTexture,toneMapped:false});
  const powerKey=box(consoleGroup,'Television power key',-.43,.606,.024,.022,.008,.008,steel,.002);
  action({id:'television',kind:'toggle',label:on=>on?'Switch off TV':'Switch on TV',x:4.12,z:1.20,radius:.93,
    approach:{x:4.18,z:1.20},control:fixtureControl(powerKey,[0,0,.004],'press',v=>powerKey.position.z=.024-v*.0025),momentary:true,onChange(on){glass.material=on?onMaterial:offMaterial;}});
  plant(consoleGroup,.697,.506,.018,.72,m.ceramic,true);
  cyl(consoleGroup,'Brass keepsake box',-.684,.544,.026,.064,.059,.077,brass);
  cyl(consoleGroup,'Keepsake lid',-.684,.588,.026,.066,.065,.012,brass);
  shadow(root,4.67,1.63,.68,1.9,.009,.25);
  solid('tv-console',4.70,.258,1.63,.43,.516,1.70);

  // Dining occupies its own end of the hall and leaves the kitchen door free.
  const dining=local(root,'Four-place dining set',1.30,5.47);
  box(dining,'Table top',0,.735,0,.86,.05,1.48,walnut,.008);
  legs(dining,0,.735,1.35,.71,walnut,.056);
  for(const side of [-1,1]){
    box(dining,'Long apron',side*.371,.654,0,.026,.113,1.35,walnut,.003);
    box(dining,'Short apron',0,.654,side*.671,.73,.113,.026,walnut,.003);
  }
  for(const side of [-1,1])for(const end of [-1,1]){
    const ch=local(dining,'Slatted dining chair',side*.608,end*.373,-side*Math.PI*.5);
    legs(ch,0,.337,.326,.423,walnut,.032);
    box(ch,'Chair seat',0,.421,0,.433,.045,.416,walnut,.009);
    box(ch,'Linen seat pad',0,.458,.006,.412,.052,.398,flax,.021);
    for(const sign of [-1,1]){
      const upright=box(ch,'Chair stile',sign*.191,.661,-.199,.034,.474,.032,walnut,.004);
      upright.rotation.x=-.07;
    }
    box(ch,'Curved crest rail',0,.895,-.216,.416,.075,.033,walnut,.005);
    for(const k of [-1,0,1])box(ch,'Back splat',k*.084,.690,-.207,.044,.349,.023,walnut,.003);
    box(dining,'Woven placemat',side*.218,.762,end*.378,.345,.004,.438,placemat,.002);
  }
  plant(dining,-.074,.765,0,.72,m.ceramic);
  cyl(dining,'Steel snack tin',.22,.814,-.009,.057,.053,.101,steel,32);
  cyl(dining,'Tin lid',.22,.870,-.009,.059,.058,.013,steel,32);
  shadow(root,1.30,5.47,2.05,1.85,.009,.20);
  solid('dining-table',1.30,.38,5.47,.86,.76,1.48);
  for(const side of [-1,1])for(const end of [-1,1])
    solid('dining-chair-'+side+'-'+end,1.30+side*.608,.45,5.47+end*.373,.44,.90,.435);
  print(root,1.73,1.66,.107,'park-print',.385,.506);
  print(root,.11,1.72,4.39,'arch-print',.295,.375,Math.PI/2);

  // Bedroom: a timber double bed, an unfitted cotton cover, a bedside lamp and a two-door wardrobe.
  const bed=local(root,'Sheesham bed',7.03,1.21);
  legs(bed,0,1.53,1.96,.36,walnut,.065);
  box(bed,'Front apron',0,.282,.969,1.59,.174,.065,walnut,.006);
  for(const side of [-1,1])box(bed,'Side rail',side*.762,.295,0,.054,.166,1.93,walnut,.005);
  box(bed,'Headboard lower rail',0,.363,-1.007,1.62,.12,.069,walnut,.005);
  box(bed,'Headboard crest',0,.947,-1.007,1.63,.111,.075,walnut,.006);
  for(const side of [-1,1])box(bed,'Headboard post',side*.77,.499,-1.006,.078,.994,.075,walnut,.005);
  for(let i=-4;i<=4;i++)box(bed,'Slatted headboard',i*.154,.652,-1.005,.081,.502,.052,walnut,.004);
  const mattress=materialMesh(bed,'Mattress',upholsteryGeometry(1.54,.227,1.97,27),pearl);
  mattress.position.y=.436;bedSupport.bind(mattress);
  const gridX=52, gridZ=62, positions=[],uv=[],indices=[];
  for(let j=0;j<=gridZ;j++)for(let i=0;i<=gridX;i++){
    const x=(i/gridX-.5)*2.07,z=(j/gridZ-.5)*2.26+.067;
    const overX=Math.max(0,Math.abs(x)-.748),overZ=Math.max(0,z-.966);
    const over=Math.hypot(overX,overZ);
    const edge=1-Math.exp(-over*9);
    const ripple=.0045*Math.sin(z*33+x*11)+.0034*Math.sin(x*26+Math.cos(z*12));
    const fx=Math.sign(x)*(Math.min(Math.abs(x),.748)+.081*(1-Math.exp(-overX*19)))+Math.sign(x)*edge*.007*Math.sin(z*45);
    const fz=Math.min(.966,z)+.054*(1-Math.exp(-overZ*17))+edge*.012*Math.cos(x*41);
    const fy=.557-over*.85+ripple+edge*.013*Math.cos(x*18+z*28);
    positions.push(fx,fy,fz);uv.push(i/gridX,j/gridZ);
    if(i<gridX&&j<gridZ){const v=j*(gridX+1)+i;indices.push(v,v+gridX+1,v+1,v+1,v+gridX+1,v+gridX+2);}
  }
  const drape=new T.BufferGeometry();drape.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  drape.setAttribute('uv',new T.Float32BufferAttribute(uv,2));drape.setIndex(indices);drape.computeVertexNormals();
  quilt.side=T.DoubleSide;bedSupport.bind(materialMesh(bed,'Draped botanical cotton bedspread',drape,quilt));
  const sage=kit.fabric(0x969b7a);
  for(const side of [-1,1]){
    const p=cushion(bed,'Sage pillow',.675,.144,.407,3.2,sage,pearl);
    p.position.set(side*.365,.631,-.696);p.rotation.y=side*-.035;p.rotation.x=.08;
  }
  shadow(root,7.03,1.21,1.89,2.30,.009,.25);
  const bedHull=solid('bed',7.03,.282,1.21,1.60,.564,2.05);
  bedHull.blocksProps=false;foamCollider('bed',7.03,1.21,1.54,1.97,.557,bedSupport);
  action({id:'bed',kind:'seat',label:'Sit on bed',x:6.03,z:1.88,radius:.86,
    support:bedSupport,seatHeight:.56,frontEdge:{x:bedHull.x-bedHull.w/2,z:1.88},
    seat:{x:6.295,z:1.88,yaw:-Math.PI/2},approach:{x:5.89,z:1.88}});

  const stand=local(root,'Bedside cabinet',5.90,.48);
  legs(stand,0,.42,.37,.08,walnut,.035);
  box(stand,'Shelf',0,.095,0,.49,.043,.438,walnut,.006);
  for(const side of [-1,1])box(stand,'Cabinet side',side*.232,.28,0,.029,.36,.429,walnut,.003);
  box(stand,'Drawer',0,.402,.016,.437,.126,.39,walnut,.006);
  box(stand,'Nightstand top',0,.489,0,.51,.045,.46,walnut,.007);
  cyl(stand,'Round drawer knob',0,.40,.224,.014,.014,.019,brass).rotation.x=Math.PI/2;
  book(stand,.02,.12,0,.218,.156,1,.04); book(stand,.008,.148,0,.216,.147,3,-.028);
  cyl(stand,'Lamp foot',.084,.53,-.066,.060,.073,.035,brass,32);
  cyl(stand,'Lamp stem',.084,.675,-.066,.008,.012,.26,brass,20);
  const shadeMat=new T.MeshStandardMaterial({color:0xd8bc89,roughness:.95,emissive:0xffc575,emissiveIntensity:.30,side:T.DoubleSide});
  const shade=cyl(stand,'Linen lampshade',.084,.854,-.066,.082,.129,.176,shadeMat,48);
  shade.userData.dynamic=true;
  const lamp=new T.PointLight(0xffc387,1.55,3.3,2);lamp.position.set(.084,.854,-.066);stand.add(lamp);
  lamp.userData.dynamic=true;
  const lampSwitch=box(stand,'Lamp stem switch',.084,.70,-.052,.016,.025,.015,m.black,.003);
  action({id:'bedside-lamp',kind:'toggle',label:on=>on?'Switch off bedside lamp':'Switch on bedside lamp',x:5.91,z:.92,radius:.85,initial:true,
    approach:{x:5.98,z:1.01},control:fixtureControl(lampSwitch,[0,.005,.0075],'press',v=>lampSwitch.rotation.x=.16-.32*v,1),
    onChange(on){lamp.visible=on;shadeMat.emissiveIntensity=on?.30:0;}});
  plant(stand,-.13,.512,.045,.53,m.ceramic,true);
  solid('bedside-cabinet',5.90,.255,.48,.51,.51,.46);
  shadow(root,5.90,.48,.70,.64,.009,.22);
  print(root,6.76,1.62,.101,'arch-print',.296,.379);
  print(root,7.30,1.62,.101,'pavilion-print',.296,.379);

  const wardrobe=local(root,'Beech laminate wardrobe',8.56,.41);
  box(wardrobe,'Wardrobe body',0,1.026,0,1.042,2.052,.596,oak,.006);
  box(wardrobe,'Low plinth',0,.041,0,.986,.080,.557,walnut,.004);
  for(const side of [-1,1]){
    const door=box(wardrobe,'Wardrobe door',side*.26,1.036,.309,.512,1.985,.024,oak,.003);
    // Rotate the sample's grain vertically on the beech doors.
    if(!door.material.userData.wardrobeGrain){
      const tex=door.material.map;tex.center.set(.5,.5);tex.rotation=Math.PI/2;
      door.material.userData.wardrobeGrain=true;
    }
    const x=side*.051;
    const y=1.05;
    box(wardrobe,'Handle bracket',x,y+.071,.338,.012,.012,.032,steel,.003);
    box(wardrobe,'Handle bracket',x,y-.071,.338,.012,.012,.032,steel,.003);
    box(wardrobe,'Long bar handle',x,y,.356,.010,.15,.01,steel,.004);
  }
  lowBasket(wardrobe,-.24,2.054,-.005,.48,.187,.38);
  box(wardrobe,'Lidded storage box',.244,2.15,0,.367,.183,.293,mat(0x524534),.008);
  box(wardrobe,'Storage box lid',.244,2.24,0,.381,.014,.303,mat(0x44372b),.004);
  shadow(root,8.56,.41,1.29,.84,.009,.22);
  solid('wardrobe',8.56,1.026,.41,1.045,2.052,.64);
  return root;
}
