// Compare the JSON downloads from the two foreground QA pages.
import {readFileSync} from 'node:fs';
import {comparePacing} from '../tests/endurance-page.mjs';
const [a,b]=process.argv.slice(2).map(path=>JSON.parse(readFileSync(path,'utf8')));
if(!a||!b || a.mode!=='endurance-baseline'||b.mode!=='endurance')throw Error('Supply the baseline and candidate foreground records, in that order.');
const matched=a.seed===b.seed && a.userAgent===b.userAgent &&
  JSON.stringify(a.presentation)===JSON.stringify(b.presentation) && Math.abs(a.targetIntervalMs-b.targetIntervalMs)<.8;
const complete=a.scoredWallSeconds>=600 && b.scoredWallSeconds>=3600 && a.checkpoints.length===1 && b.checkpoints.length===6;
const outcomes=(r,n)=>JSON.stringify(r.events.filter(e=>e.block===n&&e.outcome!=='event').map(e=>[e.name,e.outcome]));
const matchedOpening=outcomes(a,0)===outcomes(b,0),matchedClosing=outcomes(b,0)===outcomes(b,5);
const baseline=a.checkpoints[0]?.pacing,opening=b.checkpoints[0]?.pacing,closing=b.checkpoints[5]?.pacing;
const comparison=comparePacing(baseline,opening),endurance=comparePacing(opening,closing);
const performance=matched&&complete&&matchedOpening&&matchedClosing&&comparison&&endurance?[...Object.values(comparison),...Object.values(endurance)].every(Boolean):null;
const actions=b.status==='passed';
console.log(JSON.stringify({matchedPresentation:matched,matchedOpeningWork:matchedOpening,matchedClosingWork:matchedClosing,complete,baselineActionFailures:a.failures,
  baseline,opening,closing,baselineToCandidate:comparison,openingToClosing:endurance,callbackBudgetPass:performance,candidatePassed:actions},null,2));
if(!matched||!complete||!actions||performance!==true)process.exitCode=1;
