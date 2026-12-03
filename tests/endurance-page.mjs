import {enduranceRoute,enduranceSeed,workloadCounts} from './endurance-route.mjs';

const percentile=(values,p)=>values[Math.min(values.length-1,Math.ceil(values.length*p)-1)];
export function pacing(intervals,period) {
  if(!intervals.length)return null;
  const sorted=Array.from(intervals).sort((a,b)=>a-b);
  return {samples:sorted.length,p50:percentile(sorted,.50),p95:percentile(sorted,.95),
    p99:percentile(sorted,.99),worst:sorted.at(-1),lateFraction:sorted.filter(n=>n>1.5*period).length/sorted.length};
}
export function comparePacing(a,b) {
  if(!a||!b)return null;
  return {p95:b.p95<=1.10*a.p95,p99:b.p99<=1.20*a.p99,late:b.lateFraction<=a.lateFraction+.01};
}
export function startEndurance(mode){
  document.documentElement.dataset.endurance=mode;
  const blocks=mode==='endurance-baseline'?1:6;
  const panel=document.getElementById('qa-panel'),status=document.getElementById('qa-status');
  panel.querySelectorAll('a').forEach(a=>a.hidden=true);
  status.textContent='Enter the apartment to start the five-minute warm-up. Keep this Chrome window in front.';
  const result={version:1,mode,seed:enduranceSeed,warmupSeconds:300,blockSeconds:600,blocks,
    status:'waiting',userAgent:navigator.userAgent,events:[],inputs:[],minutes:[],checkpoints:[],failures:[]};
  window.projectAriEndurance=result;
  const keys=new Set(),blockReports=[];
  // Five minutes of warm-up or one ten-minute block at up to 600 callbacks/s.
  // Keep the same allocation at the first and last quiet checkpoints.
  const intervals=new Float32Array(360000);
  let length=0,minuteStart=0,clampedMs=0,lastSimTime=-1,stalledSince=null;
  result.anomalies=[];result.method='RAF callback intervals in milliseconds; late > 1.5 × warm-up median period';
  let qa,route,previous,t,epoch,wallEpoch,scoreStart,block=-1,lastMinute=-1,lastHeartbeat=-1,period=1000/60,cached;
  const snap=()=>cached??=qa.snapshot();
  function key(code,on){
    if(keys.has(code)===on)return;on?keys.add(code):keys.delete(code);
    result.inputs.push([+t.toFixed(5),code,on]);
    window.dispatchEvent(new KeyboardEvent(on?'keydown':'keyup',{key:code.replace('Key','').toLowerCase(),code,bubbles:true,cancelable:true}));
  }
  function mark(name,outcome,b,detail={}){
    block=b;const sim=qa.resources?.();
    result.events.push({t,simulation:sim?.simulationTime??qa.pose().time,tick:sim?.physicsTicks??null,block:b,name,outcome,...detail});
    if(outcome==='failed')result.failures.push({t,name,...detail});
    if(name==='score start'){
      scoreStart=t;const measured=pacing(intervals.subarray(0,length),period)?.p50;
      if(measured>0)period=Math.abs(measured-1000/60)<.8?1000/60:measured;
      result.targetIntervalMs=period;result.warmupPacing=pacing(intervals.subarray(0,length),period);result.scoreStart=t;length=minuteStart=0;clampedMs=0;
    }
    if(name==='quiet checkpoint'){
      result.checkpoints.push({block:b,t,resources:sim??null,state:snap(),clampedMs,pacing:pacing(intervals.subarray(0,length),period)});
      length=minuteStart=0;clampedMs=0;
    }
  }
  function save(){
    const link=document.createElement('a');link.download='ProjectAri-'+mode+'-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';
    link.href=URL.createObjectURL(new Blob([JSON.stringify(result)],{type:'application/json'}));
    link.textContent='Save run record';link.style.color='#fff';panel.append(link);
    link.click();
  }
  function finish(failure){
    if(result.status!=='running')return;
    if(failure)result.failures.push({t,message:failure});
    for(const held of keys)key(held,false);
    result.status=result.failures.length?'failed':'passed';result.endedAt=new Date().toISOString();
    result.wallSeconds=t;result.scoredWallSeconds=scoreStart==null?0:t-scoreStart;
    Object.assign(result,workloadCounts(result.events,blocks));
    if(result.missing.length)result.status='failed';
    result.lastFrameIntervals=Array.from(intervals.subarray(Math.max(0,length-180),length));
    result.lastState=qa?.snapshot();
    for(const cp of result.checkpoints)blockReports.push(cp.pacing);
    result.openToClose=blocks===6&&blockReports.length===6?comparePacing(blockReports[0],blockReports.at(-1)):null;
    if(result.openToClose&&!Object.values(result.openToClose).every(Boolean))result.status='failed';
    status.textContent=result.status.toUpperCase()+' · '+(failure||result.scoredWallSeconds.toFixed(1)+' s scored');
    document.documentElement.dataset.qaStatus=result.status;save();
  }
  function abort(message){return ()=>finish(message);}
  const canvas=document.getElementById('view');
  function frame(time){
    if(result.status==='waiting'){
      qa=window.apartmentQA;const state=qa?.snapshot().state;
      if(state!=='playing'){
        if(state==='failed'||state==='lost'||!document.getElementById('load-error').hidden&&document.getElementById('load-error').textContent){
          result.status='running';t=0;finish('Apartment failed to start');return;
        }
        requestAnimationFrame(frame);return;
      }
      result.status='running';result.startedAt=new Date().toISOString();epoch=previous=time;wallEpoch=Date.now();t=0;
      const gl=canvas.getContext('webgl2'),gpu=gl?.getExtension('WEBGL_debug_renderer_info');
      result.presentation={width:innerWidth,height:innerHeight,devicePixelRatio,canvas:[canvas.width,canvas.height],
        screen:[screen.width,screen.height],platform:navigator.platform,webgl2:Boolean(gl),webglVersion:gl?.getParameter(gl.VERSION),renderer:gpu?gl.getParameter(gpu.UNMASKED_RENDERER_WEBGL):gl?.getParameter(gl.RENDERER)};
      if(!gl||!document.hasFocus()||document.hidden){finish('Visible focused WebGL2 is required');return;}
      if(/swiftshader|llvmpipe|software rasterizer/i.test(result.presentation.renderer||'')){finish('Software renderer cannot score the desktop GPU gate');return;}
      route=enduranceRoute({snap,qa,key,tap:code=>{key(code,true);key(code,false);},now:()=>t,mark},{blocks});
    }
    if(result.status!=='running')return;
    t=(time-epoch)/1000;cached=null;
    const dt=time-previous;previous=time;
    if(dt>5000 || Math.abs((Date.now()-wallEpoch)-(time-epoch))>5000){
      finish('Clock discontinuity or foreground stall exceeded five seconds');return;
    }
    if(innerWidth!==result.presentation.width||innerHeight!==result.presentation.height||devicePixelRatio!==result.presentation.devicePixelRatio){
      finish('Viewport or display scale changed during the comparison');return;
    }
    if(dt>0){
      if(length===intervals.length){finish('Frame sample capacity exceeded');return;}
      intervals[length++]=dt;clampedMs+=Math.max(0,dt-250);
      if(dt>Math.max(100,period*6)&&result.anomalies.length<48)result.anomalies.push({
        t,block,action:result.events.at(-1)?.name,intervals:Array.from(intervals.subarray(Math.max(0,length-20),length))});
    }
    if(document.hidden || !document.hasFocus() || snap().state!=='playing'){finish('Lost visible focus or active simulation');return;}
    const second=Math.floor(t);
    if(second!==lastHeartbeat){
      lastHeartbeat=second;const p=qa.pose();
      if(lastSimTime===p.time){stalledSince??=t;if(t-stalledSince>2){finish('Simulation heartbeat stopped');return;}}
      else stalledSince=null;
      lastSimTime=p.time;
      if(![...p.root,...p.hips,...p.palms.flat(),...p.feet.flat(),...p.cup,...Object.values(snap().items).flat()].every(Number.isFinite)){
        finish('Nonfinite body or prop transform');return;
      }
      const minute=Math.floor((t-(scoreStart??0))/60);
      if(minute!==lastMinute || scoreStart!=null && !result.minutes.some(m=>m.scored)){
        lastMinute=minute;const recent=intervals.subarray(minuteStart,length);minuteStart=length;
        result.minutes.push({minute,scored:scoreStart!=null,t,simulation:p.time,resources:qa.resources?.()??null,
          usedJSHeapBytes:performance.memory?.usedJSHeapSize??null,intervals:pacing(recent,period),action:result.events.at(-1)?.name});
      }
      status.textContent=(scoreStart==null?'Warm-up':'Block '+(block+1)+' of '+blocks)+' · '+Math.floor(t/60)+'m '+second%60+'s';
    }
    try{if(route.next().done){finish();return;}}catch(e){finish(e.message);return;}
    requestAnimationFrame(frame);
  }
  window.addEventListener('blur',abort('Window lost focus'));
  document.addEventListener('visibilitychange',()=>{if(document.hidden)finish('Document became hidden');});
  canvas.addEventListener('webglcontextlost',abort('WebGL context lost'));
  window.addEventListener('error',e=>finish(e.message||'Runtime error'));
  window.addEventListener('unhandledrejection',e=>finish(String(e.reason)));
  requestAnimationFrame(frame);
}
