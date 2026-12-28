import {unique,overlaps,assignmentProblems,minutes,endMinute,sessionDiagnostics,participants,normalizePlace} from './session-engine.js';
const compare=(a,b)=>{for(let i=0;i<a.length;i++)if(a[i]!==b[i])return a[i]-b[i];return 0};
const onsite=b=>b.kind==='exam'&&!/дистанц|онлайн/iu.test(b.place);
export function ownExamDays(p){return new Set(p.session.blocks.filter(onsite).flatMap(b=>b.originalTeachers.map(t=>`${t}|${b.date}`)))}
function metric(blocks,calendar,baseline){const extra=new Set(),byDay=new Map(),loads=new Map();let groups=0,examGroups=0,consultations=0,preferences=0;
 for(const b of blocks){groups+=b.eventIds.length;if(b.kind==='exam')examGroups+=b.eventIds.length;else consultations++;
  for(const t of b.teachers){loads.set(t,(loads.get(t)||0)+b.duration);if(onsite(b)){const key=t+'|'+b.date;if(!baseline.has(key))extra.add(key);if(!byDay.has(key))byDay.set(key,[]);byDay.get(key).push(b)}for(const c of calendar)if(c.kind==='avoid'&&c.teacher===t&&c.date===b.date&&(!c.start||minutes(c.start)<endMinute(b))&&(!c.end||minutes(c.end)>minutes(b.start)))preferences++}}
 let gaps=0,transfers=0;for(const list of byDay.values()){list.sort((a,b)=>minutes(a.start)-minutes(b.start));for(let i=1;i<list.length;i++){gaps+=Math.max(0,minutes(list[i].start)-endMinute(list[i-1]));if(normalizePlace(list[i].place)!==normalizePlace(list[i-1].place))transfers++}}
 const imbalance=[...loads.values()].reduce((s,n)=>s+n*n,0);return {blocks:blocks.length,groups,examGroups,consultations,additionalDays:extra.size,gaps,imbalance,transfers,preferences,score:[blocks.length,examGroups,-extra.size,-gaps,-(imbalance+transfers*30+preferences*30)]};
}
export function sessionMetrics(p){const valid=p.session.blocks.filter(b=>!assignmentProblems(p,b).length),m=metric(valid,p.session.calendar,ownExamDays(p));return {...m,unresolvedExamGroups:p.session.blocks.filter(b=>b.kind==='exam'&&!valid.includes(b)).reduce((n,b)=>n+b.eventIds.length,0),unresolvedConsultations:p.session.blocks.filter(b=>b.kind==='consultation'&&!valid.includes(b)).length}}

// Calendar dates are independent for coverage, occupancy, and additional teacher-days.
// First construct feasible schedules for EVERY date. Only then spend the remaining
// budget improving each incumbent with joint consultation/commission branch-and-bound.
export function planSession(project,{timeLimit=4000,nodeLimit=300000}={},onProgress=()=>{}){
 if(!Number.isFinite(timeLimit)||timeLimit<1||!Number.isInteger(nodeLimit)||nodeLimit<1)throw Error('Неверные пределы поиска');
 const p=structuredClone(project),s=p.session;if(!s)throw Error('Сначала импортируйте сессию');
 const start=Date.now(),before=sessionMetrics(project),baseline=ownExamDays(p),reasons=new Map();let nodes=0,lastProgress=0;
 const tasks=s.blocks.filter(b=>!b.locked&&!b.manual),fixedIDs=new Set(s.blocks.filter(b=>b.locked||b.manual).map(b=>b.id));
 tasks.forEach(b=>{b.teachers=[];b.reserve=false;b.origin='unassigned'});
 function domain(b){let choices=[];if(b.kind==='consultation')choices=b.originalTeachers.map(t=>[t]);else if(b.originalTeachers.length===2)choices=[[...b.originalTeachers]];else if(b.originalTeachers.length===1)choices=p.teachers.filter(t=>t.id!==b.originalTeachers[0]).map(t=>[b.originalTeachers[0],t.id]);
  const errors=new Set();const legal=choices.filter(ts=>{const problems=assignmentProblems(p,b,ts,{ignoreOther:true});problems.forEach(x=>errors.add(x));return !problems.length});
  if(!choices.length)errors.add(b.originalTeachers.length>2?'Компонента из трёх и более исходных преподавателей требует ручного решения':'Нет допустимых исходных преподавателей');reasons.set(b.id,[...errors]);return legal;
 }
 const domains=new Map(tasks.map(b=>[b.id,domain(b)])),dates=unique(s.blocks.map(b=>b.date)).sort();
 const days=dates.map(date=>{
  const blocks=s.blocks.filter(b=>b.date===date),work=tasks.filter(b=>b.date===date&&domains.get(b.id).length),fixed=blocks.filter(b=>fixedIDs.has(b.id)&&!assignmentProblems(p,b).length);
  const current=()=>metric([...fixed,...work.filter(b=>b.teachers.length)],s.calendar,baseline).score;
  const old=structuredClone(project);old.session.blocks=old.session.blocks.filter(b=>b.date===date);for(const b of old.session.blocks)if(!fixedIDs.has(b.id)&&assignmentProblems(old,b).length)b.teachers=[];
  return {date,blocks,work,current,bestScore:metric(old.session.blocks.filter(b=>!assignmentProblems(old,b).length),s.calendar,baseline).score,best:new Map(old.session.blocks.map(b=>[b.id,[...b.teachers]])),complete:false,limited:false};
 });
 function solve(day,deadline,improve){
  day.work.forEach(b=>{b.teachers=[]});let interrupted=false,foundFull=false;
  const compatible=(b,ts)=>!day.blocks.some(other=>other.id!==b.id&&overlaps(b,other)&&ts.some(t=>participants(other).includes(t)));
  const cost=(b,ts)=>ts.reduce((n,t)=>n+(onsite(b)&&!baseline.has(t+'|'+b.date)&&!day.blocks.some(x=>x.teachers.includes(t)&&onsite(x))?100000:0)+day.blocks.filter(x=>x.teachers.includes(t)).length,0);
  function save(){const score=day.current();if(compare(score,day.bestScore)>0){day.bestScore=score;day.best=new Map(day.blocks.map(b=>[b.id,[...b.teachers]]))}return score}
  function dfs(remaining){
   if(nodes>=nodeLimit||Date.now()>=deadline){interrupted=true;return false}nodes++;
   if(Date.now()-lastProgress>200){onProgress({nodes,remaining:remaining.length,date:day.date,phase:improve?'improve':'feasibility'});lastProgress=Date.now()}
   const score=save(),possibleBlocks=score[0]+remaining.length,possibleGroups=score[1]+remaining.reduce((n,b)=>n+(b.kind==='exam'?b.eventIds.length:0),0);
   if(possibleBlocks<day.bestScore[0]||possibleBlocks===day.bestScore[0]&&possibleGroups<day.bestScore[1])return false;
   if(improve&&possibleBlocks===day.bestScore[0]&&possibleGroups===day.bestScore[1]&&score[2]<day.bestScore[2])return false;
   if(!remaining.length){foundFull=true;return !improve}
   let chosen,choices;for(const b of remaining){const available=domains.get(b.id).filter(ts=>compatible(b,ts));if(!choices||available.length<choices.length||available.length===choices.length&&b.eventIds.length>chosen.eventIds.length){chosen=b;choices=available}if(!choices.length)break}
   const rest=remaining.filter(b=>b!==chosen);choices.sort((a,b)=>cost(chosen,a)-cost(chosen,b)||a.join().localeCompare(b.join()));
   for(const ts of choices){chosen.teachers=ts;const done=dfs(rest);chosen.teachers=[];if(done)return true;if(interrupted)return false}
   // Coverage phase must backtrack before it may abandon a block. Improvement
   // phase also explores partial solutions when full coverage is impossible.
   if(improve&&!interrupted)dfs(rest);return false;
  }
  dfs(day.work);day.blocks.forEach(b=>{if(!fixedIDs.has(b.id))b.teachers=day.best.get(b.id)||[]});
  if(improve){day.complete=!interrupted;day.limited=interrupted}else day.feasible=foundFull;
 }
 // Fair per-day budgets prevent an early combinatorial day starving later dates.
 for(let i=0;i<days.length;i++)solve(days[i],Math.min(start+timeLimit,Date.now()+Math.max(1,(start+timeLimit*.6-Date.now())/(days.length-i))),false);
 for(let i=0;i<days.length;i++)solve(days[i],Math.min(start+timeLimit,Date.now()+Math.max(1,(start+timeLimit-Date.now())/(days.length-i))),true);
 for(const b of s.blocks){if(fixedIDs.has(b.id))continue;b.reserve=onsite(b)&&b.teachers.some(t=>!baseline.has(t+'|'+b.date));b.origin=b.teachers.length?'automatic':'unassigned'}
 const after=sessionMetrics(p),diagnostics=sessionDiagnostics(p),unresolved=diagnostics.filter(d=>d.status==='conflict'||d.status==='pending').map(d=>({...d,reasons:unique([...d.problems,...(reasons.get(d.id)||[])])}));
 const changes=s.blocks.filter(b=>JSON.stringify(b)!==JSON.stringify(project.session.blocks.find(x=>x.id===b.id))).map(b=>({id:b.id,before:project.session.blocks.find(x=>x.id===b.id)?.teachers||[],after:b.teachers,reserve:b.reserve}));
 const limited=days.some(d=>d.limited);return {session:s,before,after,changes,unresolved,nodes,optimal:!limited,limited,days:days.map(d=>({date:d.date,feasible:d.feasible,optimal:d.complete,blocks:d.bestScore[0]})),algorithm:'Per-day joint constraint search: feasibility first, then lexicographic branch-and-bound (daily workload tie-break)',elapsed:Date.now()-start};
}
