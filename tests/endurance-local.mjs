// Same workload as the foreground page, using the source fixture's simulated clock.
// node tests/endurance-local.mjs <output.json> [hero|quick|baseline|hour] [fixture root] [pose.json]
import {writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {enduranceRoute,enduranceSeed,workloadCounts} from './endurance-route.mjs';
const [output,mode='hour',root,poseFile]=process.argv.slice(2);
if(!output || !['hero','ladle','quick','baseline','hour'].includes(mode))throw Error('Supply an output path and a valid workload.');
const game=await import(root?pathToFileURL(resolve(root,'tests/local-game.mjs')):new URL('./local-game.mjs',import.meta.url));
const {bootLocalGame,ticks,element,press,tap,T}=game;
const cadence=process.env.ENDURANCE_HZ||'60';
if(!['30','60','120','variable'].includes(cadence)||poseFile&&cadence!=='60')throw Error('Invalid cadence for workload or pose capture');
let sequence=enduranceSeed;
function rate(){
  if(cadence!=='variable')return Number(cadence);
  sequence=(Math.imul(sequence,1664525)+1013904223)>>>0;
  return sequence%271===0?5:25+70*sequence/4294967296;
}
const wallStart=Date.now();await bootLocalGame();element('start').click();ticks(2);
const qa=window.apartmentQA,actor=game.drawnScene.getObjectByName('Ari Kale'),skin=actor.getObjectByName('Skin');
const cup=game.drawnScene.getObjectByName('Steel water tumbler'),vec=new T.Vector3(),quat=new T.Quaternion();
const events=[],inputs=[],minutes=[],checkpoints=[],frames=[],keys=new Set();
const canon=n=>+n.toFixed(5);
const pose=o=>[...o.position.toArray(),...o.quaternion.toArray()].map(canon);
const world=o=>[...o.getWorldPosition(vec).toArray(),...o.getWorldQuaternion(quat).toArray()].map(canon);
let t=0,block=-1,cached,scoreTime,frame=0,lastMinute=-1;
const snapshot=()=>cached??=qa.snapshot();
function mark(name,outcome,b,detail={}){
  block=b;events.push({t:canon(t),block:b,name,outcome,...detail});if(name==='score start')scoreTime=t;
  if(name==='quiet checkpoint')checkpoints.push({t:canon(t),block:b,resources:qa.resources?.(),state:snapshot()});
}
function key(code,on){if(keys.has(code)===on)return;on?keys.add(code):keys.delete(code);inputs.push([canon(t),code,on]);press(code,on);}
const route=enduranceRoute({snap:snapshot,qa,now:()=>t,key,tap:code=>{key(code,true);key(code,false);},mark},
  {blocks:mode==='baseline'?1:6,timed:mode==='hour'||mode==='baseline',heroOnly:mode==='hero',ladleOnly:mode==='ladle'});
const report={mode,cadence,seed:enduranceSeed,clock:'simulated display; no browser pacing',events,inputs,minutes,checkpoints};
try{
  while(true){
    cached=null;
    if(route.next().done)break;
    if(poseFile && frame%2===0){
      actor.updateMatrixWorld(true);
      frames.push({t:canon(t),root:pose(actor),b:skin.skeleton.bones.map(b=>pose(b)),j:skin.skeleton.bones.map(world),
        m:skin.morphTargetInfluences.map(canon),cup:world(cup),held:snapshot().held,seat:snapshot().seatAmount,
        eyes:qa.pose().eyes,focus:qa.attention?.(),cam:world(game.drawnCamera)});
    }
    const minute=Math.floor((t-(scoreTime??0))/60+1e-8);
    if(scoreTime!=null && minute!==lastMinute){lastMinute=minute;minutes.push({minute,t:canon(t),room:snapshot().room,resources:qa.resources?.()});}
    if(t>4020)throw Error('Exceeded outer workload timeout');
    const hz=rate();ticks(1,hz);frame++;t=cadence==='variable'?t+1/hz:frame/Number(cadence);
  }
  report.status=events.some(e=>e.outcome==='failed')?'failed':'passed';
  if(report.status==='failed')process.exitCode=1;
}catch(error){report.status='failed';report.reason=error.message;mark('workload','failed',block,{message:error.message});report.state=snapshot();console.error(error.message);process.exitCode=1;}
finally{
  for(const k of keys)key(k,false);
  Object.assign(report,{elapsedSimulationSeconds:t,elapsedHostSeconds:(Date.now()-wallStart)/1000,scoreStart:scoreTime,lastBlock:block});
  if(['baseline','hour','quick'].includes(mode)){
    Object.assign(report,workloadCounts(events,mode==='baseline'?1:6));
    if(report.missing.length){report.status='failed';process.exitCode=1;}
  }
  if(output!=='-')writeFileSync(output,JSON.stringify(report));
  if(poseFile)writeFileSync(poseFile,JSON.stringify({hz:30,frames,bones:skin.skeleton.bones.map(b=>b.name),morphs:skin.morphTargetDictionary,events}));
  console.log(JSON.stringify({status:report.status,t,events:events.length,block,last:events.slice(-3)}));
}
