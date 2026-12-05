import assert from 'node:assert/strict';
import * as game from './local-game.mjs';
import {enduranceRoute,enduranceSeed} from './endurance-route.mjs';
import {armShirtOverlap} from './seat-contact.mjs';

const cadence=process.argv[2]||'60';
let seed=enduranceSeed;
function frameRate(){
  if(cadence!=='variable')return Number(cadence);
  seed=(Math.imul(seed,1664525)+1013904223)>>>0;
  return seed%271===0?5:25+70*seed/4294967296;
}
await game.bootLocalGame();
game.element('start').click();game.ticks(2);
const qa=window.apartmentQA,actor=game.drawnScene.getObjectByName('Ari Kale');
const keys=new Set(),digits=['Thumb','Index','Middle','Ring','Pinky'];
const hand=[],firstTouch=Array(5).fill(null),intersections=[],stirIntersections=[];
let time=0,frame=0,afterTap,attach,cache,gripAtLift;
let peakExtension=0,peakDeviation=0;
function key(code,on){
  if(keys.has(code)===on)return;
  on?keys.add(code):keys.delete(code);
  game.press(code,on);
}
const snap=()=>cache??=qa.snapshot();
const route=enduranceRoute({snap,qa,now:()=>time,key,tap:code=>{key(code,true);key(code,false);},
  mark(name,result,block,detail){
    if(name==='operate kitchen-tap' && result==='complete')afterTap=time;
    if(name==='grip acquired' && detail?.object==='tumbler' && attach===undefined){
      attach=time;gripAtLift=qa.tumblerContact();
    }
  }},{blocks:1,timed:false});
while(time<200){
  cache=null;
  if(route.next().done)break;
  const interaction=qa.interaction();
  if((attach===undefined && interaction?.id==='tumbler') || (attach!==undefined && time-attach<=.05)){
    const {rotations}=qa.joints();
    hand.push({time,angles:digits.map(name=>[1,2,3].flatMap(n=>rotations['RightHand'+name+n]))});
    if(interaction?.time>.45){
      qa.tumblerContact().digitGapsMm.forEach((gap,i)=>{
        if(firstTouch[i]===null && gap!==null && Math.abs(gap)<=2)firstTouch[i]=time;
      });
    }
  }
  if(snap().item==='ladle' && snap().usingItem && frame%3===0 && stirIntersections.length<7){
    const stirTime=qa.heldPose().time;
    if(stirTime>=.68+.20*stirIntersections.length)stirIntersections.push(armShirtOverlap(actor).Right.inside);
  }
  if(afterTap!==undefined){
    const elapsed=time-afterTap;
    if(elapsed>1.05)break;
    assert.equal(snap().item,'ladle','Tap or turn lost ownership of the ladle');
    const wrist=qa.joints().sides[0];
    peakExtension=Math.max(peakExtension,-wrist.wristFlexion);
    peakDeviation=Math.max(peakDeviation,Math.abs(wrist.wristDeviation));
    if(elapsed>=intersections.length*.12)intersections.push(armShirtOverlap(actor).Right.inside);
  }
  const hz=frameRate();game.ticks(1,hz);frame++;
  time=cadence==='variable'?time+1/hz:frame/Number(cadence);
}
assert.ok(hand.length>10 && attach!==undefined,'Missing cup pickup');
// Project the three joint rotations for each digit onto its observed open-to-held path.
function closingTime(digit){
  const first=hand[0].angles[digit],last=hand.at(-1).angles[digit];
  const arc=last.map((angle,j)=>angle-first[j]);
  const length=arc.reduce((sum,a)=>sum+a*a,0);
  assert.ok(length>64,'Digit did not close');
  let previous=0;
  for(let i=1;i<hand.length;i++){
    const progress=hand[i].angles[digit].reduce((sum,a,j)=>sum+(a-first[j])*arc[j],0)/length;
    if(progress>=.8){
      const fraction=(.8-previous)/(progress-previous);
      return game.T.MathUtils.lerp(hand[i-1].time,hand[i].time,fraction);
    }
    previous=progress;
  }
  assert.fail('Missing closure for '+digits[digit]);
}
const spread=a=>1000*(Math.max(...a)-Math.min(...a));
const closureSpreadMs=spread(digits.map((_,i)=>closingTime(i)));
assert.ok(closureSpreadMs>45 && closureSpreadMs<280,'Cup closure spread '+closureSpreadMs);
assert.ok(firstTouch.every(Number.isFinite) && gripAtLift.padErrorMm<1.6 && gripAtLift.oppositionDeg>90,'Cup lifted without opposed pad contact');
assert.ok(afterTap!==undefined && intersections.length>=8,'Missing tap exit');
assert.ok(stirIntersections.length===7 && Math.max(...stirIntersections)===0,'Forearm crossed the shirt while stirring: '+stirIntersections);
assert.ok(peakExtension<35,'Ladle forced the wrist into '+peakExtension+' degrees of extension');
assert.ok(peakDeviation<34,'Ladle forced the wrist sideways by '+peakDeviation+' degrees');
assert.equal(Math.max(...intersections),0,'Carrying arm crossed the shirt after the tap');
console.log('Kitchen transfer and tumbler pickup',cadence,JSON.stringify({peakExtension,peakDeviation,intersections,stirIntersections,
  closureSpreadMs,padContactSpreadMs:spread(firstTouch),padErrorMm:gripAtLift.padErrorMm}));
