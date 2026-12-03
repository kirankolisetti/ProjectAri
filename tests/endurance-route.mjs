// A single apartment instance is driven exclusively through its normal controls.
// Times are seconds on the host clock. The source runner supplies a simulated clock.
export const enduranceSeed = 108;
export const opening = [3.30, 4.25];
const hall = [3.30,3.48], dining = [1.34,4.43], kitchen = [3.1,8.98];
const sofaNear = [1.36,3.21], sofaFar = [1.32,2.15], bedDoor = [4.42,3.35];
const kitchenRoute = [[3.65,6.43],[3.65,7.50],[3.58,8.95]];
const middleProps = ['case','bucket','box','bottle'];

export function* enduranceRoute(io, {blocks=6, warmup=300, timed=true, heroOnly=false, ladleOnly=false, seed=enduranceSeed}={}) {
  const {snap,qa,now,mark} = io;
  let heading=.45, block=-1, cupOnDining=false, circle;
  const ready=()=>!snap().busy && !snap().usingItem;
  function require(ok, message) { if(!ok) throw Error(message); }
  function* until(ok, seconds, label) {
    const end=now()+seconds;
    while(!ok()) {
      if(now()>end) throw Error(label+' timed out at '+JSON.stringify(snap().player)+'; prompt '+snap().action);
      yield;
    }
  }
  function* wait(seconds) {const end=now()+seconds;while(now()+1e-7<end)yield;}
  function* windowAt(time) {if(timed && now()<time)yield* wait(time-now());}
  function* walk(...waypoints) {
    const held=new Set();
    function steer(key,drive,cross){
      // Keep a diagonal key down through small heading corrections. Reversing
      // or passing the destination still releases it immediately.
      const threshold=Math.max(.033,Math.abs(cross)*(held.has(key) ? .29 : .53));
      const on=drive>threshold;
      if(on!==held.has(key)){
        if(on)held.add(key);else held.delete(key);
        io.key(key,on);
      }
    }
    try {
      for(const [index,[x,z]] of waypoints.entries()) {
        const final=index===waypoints.length-1;
        const start=now(), origin=snap().player;
        const legX=x-origin.x,legZ=z-origin.z,length=Math.hypot(legX,legZ);
        while(true) {
          const p=snap().player,dx=x-p.x,dz=z-p.z;
          if(circle){
            require(snap().held,'Cup lost while circling table');
            const angle=Math.atan2(p.z-2.41,p.x-1.98);
            circle.travel+=Math.atan2(Math.sin(angle-circle.last),Math.cos(angle-circle.last));circle.last=angle;
          }
          const distance=Math.hypot(dx,dz);
          if(final ? distance<.084 && p.speed<.14 : distance<.18)break;
          if(now()-start>9)throw Error('Path to '+x+','+z+' blocked at '+p.x.toFixed(3)+','+p.z.toFixed(3));
          const along=length ? ((p.x-origin.x)*legX+(p.z-origin.z)*legZ)/length : 0;
          const fraction=length ? Math.min(1,(Math.max(0,along)+.40)/length) : 1;
          // Brake for the interaction, but carry speed through the route bends.
          const sx=origin.x+fraction*legX-p.x-(final?p.vx*Math.abs(p.vx)/17:0);
          const sz=origin.z+fraction*legZ-p.z-(final?p.vz*Math.abs(p.vz)/17:0);
          const forward=-sx*Math.sin(heading)-sz*Math.cos(heading);
          const right=sx*Math.cos(heading)-sz*Math.sin(heading);
          steer('KeyW',forward,right);steer('KeyS',-forward,right);
          steer('KeyD',right,forward);steer('KeyA',-right,forward);
          yield;
        }
      }
    } finally { for(const key of held)io.key(key,false); }
  }
  function* select(id) {
    yield* wait(.06);
    for(let i=0;snap().action!==id && i<12;i++){io.tap('KeyQ');yield* wait(.055);}
    require(snap().action===id,'Expected '+id+' at '+JSON.stringify(snap().player)+'; offered '+snap().action);
    io.tap('KeyE');
  }
  function* counted(name, act) {
    mark(name,'attempt',block);
    try {yield* act(); mark(name,'complete',block);}
    catch(error){mark(name,'failed',block,{message:error.message});throw error;}
  }
  function* pickup(id) {
    yield* counted('acquire '+id,function*(){
      yield* select(id);yield* until(()=>id==='tumbler'?snap().held:snap().item===id,5,'Acquire '+id);
      mark('grip acquired','event',block,{object:id});yield* until(ready,3,'Pickup recovery');
    });
  }
  function* release(id, place) {
    const cup=id==='tumbler',action=cup?(place==='kitchen'?'place-kitchen':place?'place-dining':'release'):(place?'put-':'release-')+id;
    yield* counted(action,function*(){
      yield* select(action);yield* until(()=>cup?!snap().held:!snap().item,5,action);
      mark('support transfer','event',block,{object:id,destination:place?'surface':'gravity'});
      yield* until(ready,3,'Release recovery');yield* wait(.75);
      if(cup && place)require(Math.abs(snap().tumblerHeight-(place==='kitchen'?.959:.819))<.017,'Tumbler missed support');
      if(!cup)yield* until(()=>{const r=qa.itemSupport(id);return r.position.every(Number.isFinite)&&(r.asleep||r.supported&&r.speed<.10);},8,'Released '+id+' settling');
    });
  }
  function* sit(id) {
    yield* select(id);
    yield* until(()=>snap().seat===id && snap().seatAmount>.01,5,'Seat descent');
    yield* until(()=>snap().seatAmount===1,3,'Seat contact');
    mark('settled '+id,'event',block);yield* wait(.8);
  }
  function* stand() {
    io.tap('KeyE');yield* until(()=>snap().seatAmount<.99,3,'Seat off');
    mark('seat off','event',block);
    yield* until(()=>!snap().seat && ready(),4,'Stand recovery');
  }
  function* toggle(id) {
    const first=snap().actions[id];
    yield* counted('operate '+id,function*(){
      yield* select(id);yield* until(()=>snap().actions[id]!==first && ready(),7,id+' actuation');
      if(!id.endsWith('door')) {
        const contact=qa.fixtureContact();
        require(contact?.id===id && contact.hand===(snap().held||snap().item?'left':'right') && contact.changeGapMm<=6,'Fixture contact mismatch '+id);
      }
    });
  }
  function* use(id) {
    yield* counted('use '+id,function*(){
      const tv=snap().actions.television;
      io.tap('KeyF');yield* until(()=>snap().usingItem,2,id+' start');
      yield* until(()=>!snap().usingItem,5,id+' recovery');
      require(snap().item===id && (id!=='remote'||snap().actions.television!==tv),'Lost grip or missed remote press');
    });
  }
  function* hero(reverse) {
    yield* counted('hero '+(reverse?'counterclockwise':'clockwise'),function*(){
      yield* walk(opening);
      if(!cupOnDining)yield* walk([3.15,5.65],[3.16,6.43],[1.66,6.44]);
      else yield* walk([2.68,4.43],dining);
      yield* pickup('tumbler');
      if(!cupOnDining)yield* walk([2.75,6.44],[2.75,4.43]);
      else yield* walk([2.68,4.43]);
      if(reverse){
        io.key('ShiftLeft',true);
        try{yield* walk([2.76,3.49],[2.78,1.40]);}finally{io.key('ShiftLeft',false);}
        yield* walk([1.34,1.39],sofaFar);
      }else yield* walk([2.65,3.49],[1.45,3.53],sofaNear);
      yield* sit('sofa');io.tap('KeyF');yield* until(()=>snap().sip>.97,3,'Seated sip');
      const lip=qa.lipContact?.();
      mark('sip peak','event',block,{grip:qa.tumblerContact(),lipGapMm:lip});
      if(lip!=null)require(lip<5,'Missed lip at peak sip');
      yield* until(()=>!snap().sipping,3,'Lower cup');yield* stand();
      require(snap().held,'Standing released tumbler');
      const p=snap().player;circle={last:Math.atan2(p.z-2.41,p.x-1.98),travel:0};
      if(reverse)yield* walk([1.43,3.50],[2.77,3.51],[2.78,1.39],[3.26,1.40]);
      else yield* walk([1.32,1.40],[2.78,1.40],[2.78,3.50]);
      require((reverse?-1:1)*circle.travel>Math.PI,'Coffee table was not circled on the requested side');
      mark('table turn','event',block,{degrees:circle.travel*180/Math.PI});circle=null;
      yield* walk(hall,[2.68,4.43],dining);yield* release('tumbler',true);
      cupOnDining=true;yield* walk([2.68,4.43],opening);
    });
  }
  function* interruption(variant) {
    yield* counted('interruption recovery',function*(){
      yield* walk([2.68,4.43],dining);
      if(variant===0){
        yield* select('tumbler');yield* until(()=>qa.interaction()?.time>.085,5,'Pre-grip reach');
        io.key('KeyS',true);yield* wait(.12);io.key('KeyS',false);
        require(!snap().held && ready(),'Canceled pickup changed ownership');
        mark('pickup before contact','canceled',block);yield* walk(dining);yield* pickup('tumbler');
      }else if(variant===1){
        yield* select('tumbler');yield* until(()=>snap().held,5,'Latch');
        io.key('KeyS',true);io.tap('KeyE');yield* wait(.14);io.key('KeyS',false);
        yield* until(ready,3,'Post-grip redirect');require(snap().held,'Redirect lost acquired cup');
        mark('redirect after grip','event',block);
      }else {
        yield* pickup('tumbler');yield* walk([2.68,4.43],[2.65,3.49],[1.45,3.53],sofaNear);
        yield* select('sofa');yield* until(()=>snap().seatAmount>.30 && snap().seatAmount<.80,6,'Partial seat');
        io.tap('KeyE');yield* until(()=>!snap().seat,4,'Reverse partial seat');
        require(snap().held,'Partial stand lost cup');mark('partial descent','canceled',block);
        yield* walk([1.45,3.53],[2.65,3.49]);
      }
      yield* walk([2.75,4.43],opening);
      yield* release('tumbler',false);yield* pickup('tumbler');
      yield* walk([2.68,4.43],dining);yield* release('tumbler',true);
      yield* walk([2.68,4.43],opening);
    });
  }
  function* storeLadle(){
    try{yield* release('ladle',true);yield* pickup('ladle');}
    catch(error){if(snap().item!=='ladle'||!ready())throw error;}
    yield* walk([2.75,8.01]);yield* release('ladle',false);
  }
  function* approachLoose(id){
    const [x,,z]=snap().items[id],p=snap().player,d=Math.hypot(p.x-x,p.z-z);
    if(d>.62)yield* walk([x+.56*(p.x-x)/d,z+.56*(p.z-z)/d]);
  }
  function* kitchenTrip() {
    yield* walk(...kitchenRoute);
    const [x,y]=snap().items.ladle;
    if(y<.3)yield* approachLoose('ladle');else yield* walk(x>2.5?kitchen:[1.16,8.99]);
    yield* pickup('ladle');yield* walk([1.16,8.99]);yield* use('ladle');
    yield* walk([2.12,8.70]);io.tap('KeyF');yield* wait(.20);require(!snap().usingItem,'Stirred away from pot');
    yield* walk([1.16,8.99],[2.12,8.70]);yield* toggle('kitchen-tap');
    yield* walk(kitchen);yield* storeLadle();
    yield* walk(...[...kitchenRoute].reverse(),opening);
  }
  function* remoteTrip() {
    yield* walk(hall,[3.05,2.45],[2.55,Math.min(2.76,Math.max(2.22,snap().items.remote[2]))]);
    yield* pickup('remote');yield* use('remote');
    yield* walk([3.62,2.75],[3.64,1.28],[3.94,1.28]);yield* toggle('television');
    yield* walk([3.36,.90],[2.42,.69]);yield* toggle('living-fan');yield* walk([2.42,.69]);yield* toggle('living-fan');
    yield* walk([3.57,1.02],[3.57,2.66],[3.09,2.66]);yield* release('remote',false);
    try{
      yield* pickup('remote');yield* walk([2.52,2.76]);yield* release('remote',true);
    }catch(error){
      if(snap().item || !ready())throw error;
      mark('remote remains on floor','event',block);
    }
    yield* walk(hall,opening);
  }
  function* mobility() {
    yield* walk([3.30,3.48]);io.key('ShiftLeft',true);
    try{yield* walk([3.30,6.44]);}finally{io.key('ShiftLeft',false);}
    heading=qa.pose().yaw-Math.PI;io.tap('KeyC');
    for(const code of ['KeyS','KeyA','KeyD','KeyW']){io.key(code,true);yield* wait(.20);io.key(code,false);yield* wait(.22);}
    io.tap('KeyC');
    yield* walk([4.42,5.55]);yield* toggle('bath-door');yield* walk([4.42,5.55]);yield* toggle('bath-door');
    yield* walk([5.75,5.55],[6.23,5.41]);yield* toggle('basin-tap');yield* walk([6.23,5.41]);yield* toggle('basin-tap');
    yield* walk([6.22,5.63],[7.45,5.58],[8.37,5.51]);require(snap().player.y>.065,'Shower ascent missed');
    yield* toggle('shower');yield* walk([8.37,5.51]);yield* toggle('shower');yield* walk([7.45,5.58]);require(snap().player.y<.015,'Shower descent missed');
    yield* walk([5.75,5.55],[4.42,5.55],opening);
  }
  function* alignCamera(desired){
    // First person inherits the body yaw. Restore the original orbit through
    // the game's arrow control and measure elapsed simulation time, including
    // any clamped frame, to keep subsequent input in that same coordinate frame.
    const error=()=>Math.atan2(Math.sin(desired-heading),Math.cos(desired-heading));
    const deadline=now()+6;
    try{
      while(Math.abs(error())>.04){
        require(now()<deadline,'Camera could not align for the next route');
        const direction=Math.sign(error()),began=qa.pose().time;
        io.key('ArrowLeft',direction>0);io.key('ArrowRight',direction<0);
        yield;
        heading+=direction*(qa.pose().time-began)*1.88;
      }
    }finally{io.key('ArrowLeft',false);io.key('ArrowRight',false);}
    return -error();
  }
  function* loadedBed() {
    yield* walk([2.68,4.43],dining);yield* pickup('tumbler');
    mark('loaded doorway','attempt',block);yield* walk(hall,bedDoor);yield* toggle('bed-door');yield* walk(bedDoor);yield* toggle('bed-door');
    yield* walk([5.80,3.35]);require(snap().held && snap().room==='bedroom','Loaded doorway crossing');
    mark('loaded doorway','complete',block);
    mark('bed transfer','attempt',block);yield* walk([5.90,1.92]);yield* sit('bed');yield* stand();require(snap().held,'Bed transfer lost cup');
    mark('bed transfer','complete',block);yield* walk([5.58,2.45]);yield* toggle('bed-fan');yield* walk([5.58,2.45]);yield* toggle('bed-fan');
    yield* walk([5.93,1.23]);yield* toggle('bedside-lamp');yield* walk([5.93,1.23]);yield* toggle('bedside-lamp');
    yield* walk([5.80,3.35],bedDoor,hall,opening,...kitchenRoute,kitchen);
    yield* release('tumbler','kitchen');yield* walk(...[...kitchenRoute].reverse(),opening);
  }
  function* rotated(id) {
    const home=snap().items[id];
    const routes={
      book:[hall,[3.57,2.21],[4.03,2.03]], box:[hall,[4.03,3.35],bedDoor,[4.76,3.35],[5.25,3.35],[5.84,3.35],[7.72,3.02]],
      case:[hall,bedDoor,[5.84,3.35],[6.65,4.02],[8.45,4.02],[8.52,3.28],[8.37,2.56],[8.65,1.72]],
      bucket:[[4.42,5.55],[5.80,5.55],[7.78,5.58],[8.81,5.65]],
      bottle:[[3.66,6.44],[3.66,7.33],[3.97,7.35]]};
    // The case route skirts the carton on the bedroom floor. Align the controls
    // with the room so a diagonal key chord cannot cut into the stationary box.
    // The same alignment keeps the carried carton square to the narrow doorway.
    if(id==='box'||id==='case')yield* alignCamera(0);
    const route=routes[id];yield* walk(...route);
    if(id==='book'&&home[1]<.3)yield* approachLoose('book');
    try{yield* pickup(id);}
    catch(error){
      if(snap().item||!ready())throw error;
      yield* walk(...[...route].reverse().slice(1),opening);return;
    }
    if(id==='book'||id==='bottle')yield* use(id);
    yield* walk(...[...route].reverse(),[3.24,4.05],dining);
    yield* release(id,true);yield* pickup(id);
    // Return the bucket to the far end of the tray. Dropping it directly on
    // the approach can leave the settled bucket between Ari and the mixer.
    const dropRoute=id==='bucket' ? [...route.slice(0,-1),[8.22,5.78],[8.22,6.35]] : route;
    yield* walk([2.75,4.43],...dropRoute);
    yield* release(id,false);yield* walk(...[...dropRoute].reverse().slice(1),opening);
  }
  const start=now();
  if(heroOnly){yield* hero(false);return;}
  if(ladleOnly){
    yield* walk(...kitchenRoute,[1.16,8.99]);yield* pickup('ladle');yield* use('ladle');
    yield* walk([2.12,8.70]);yield* wait(.85);yield* walk([1.16,8.99],kitchen);
    yield* release('ladle',true);return;
  }
  // Condition the cup through ordinary pickup/placement before either scored lap.
  yield* hero(false);
  // Normalize movable starting targets with the same controls used in the run.
  yield* walk(hall,[3.05,2.24],[2.55,2.24]);yield* pickup('remote');
  yield* walk([2.52,2.76]);yield* release('remote',true);
  yield* walk(hall,opening,...kitchenRoute,[1.16,8.99]);yield* pickup('ladle');yield* walk(kitchen);
  yield* storeLadle();
  yield* walk(...[...kitchenRoute].reverse(),opening,hall,[3.57,2.21],[4.03,2.03]);
  yield* pickup('book');yield* walk([4.03,2.03]);yield* release('book',false);
  yield* walk([3.57,2.21],hall,opening);
  yield* windowAt(start+warmup);
  const scored=now();mark('score start','event',block);
  for(block=0;block<blocks;block++){
    const at=scored+block*600;mark('block start','event',block);
    yield* hero(false);yield* hero(true);
    yield* windowAt(at+140);yield* interruption((block===5?0:block)%3);
    yield* windowAt(at+215);yield* kitchenTrip();yield* remoteTrip();
    yield* windowAt(at+330);yield* mobility();
    yield* windowAt(at+420);yield* loadedBed();yield* rotated(block===0||block===5?'book':middleProps[(block-1+seed)%middleProps.length]);
    yield* windowAt(at+520);
    yield* walk(...kitchenRoute,kitchen);yield* pickup('tumbler');yield* walk(...[...kitchenRoute].reverse(),opening,[2.68,4.43],dining);yield* release('tumbler',true);
    yield* walk([2.70,4.43],opening);
    const cameraError=yield* alignCamera(.45);
    mark('monitoring view','event',block,{headingErrorDeg:cameraError*180/Math.PI});
    require(Math.abs(cameraError)<.06,'Checkpoint camera missed its starting heading');
    require(!snap().held&&!snap().item&&!snap().seat&&ready()&&snap().player.speed<.15,'Checkpoint state');
    if(timed)require(now()<=at+600.1,'Block exceeded 10 minutes');
    yield* windowAt(at+600);mark('quiet checkpoint','complete',block);
  }
}

export function workloadCounts(events,blocks){
  const counts={},missing=[];
  for(let n=0;n<blocks;n++){
    const rows=events.filter(e=>e.block===n);
    for(const e of rows){
      if(e.outcome==='event')continue;
      const row=counts[e.name]??={attempt:0,complete:0,canceled:0,failed:0};
      row[e.outcome]++;
    }
    for(const name of ['hero clockwise','hero counterclockwise','interruption recovery','use ladle',
      'use remote','bed transfer','loaded doorway','quiet checkpoint']){
      if(rows.filter(e=>e.name===name&&e.outcome==='complete').length!==1)missing.push([n+1,name]);
    }
  }
  return {counts,missing};
}
