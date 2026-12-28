import {unique,overlaps,assignmentProblems,calendarBlocked,positionKind,minutes,endMinute,sessionDiagnostics,participants} from './session-engine.js';
const compare=(a,b)=>{for(let i=0;i<a.length;i++){if(a[i]!==b[i])return a[i]-b[i]}return 0};
const onsite=b=>b.kind==='exam'&&!/дистанц|онлайн/iu.test(b.place);
export function ownExamDays(p){return new Set(p.session.blocks.filter(onsite).flatMap(b=>(b.manual?b.teachers:b.originalTeachers).map(t=>`${t}|${b.date}`)))}
export function sessionMetrics(p){const baseline=ownExamDays(p),extra=new Set(),byDay=new Map(),loads=new Map();let blocks=0,groups=0,preferences=0;
 for(const b of p.session.blocks){if(assignmentProblems(p,b).length)continue;blocks++;groups+=b.eventIds.length;for(const t of b.teachers){loads.set(t,(loads.get(t)||0)+b.duration);if(onsite(b)){const key=t+'|'+b.date;if(!baseline.has(key))extra.add(key);if(!byDay.has(key))byDay.set(key,[]);byDay.get(key).push(b)}for(const c of p.session.calendar)if(c.kind==='avoid'&&c.teacher===t&&c.date===b.date&&(!c.start||minutes(c.start)<endMinute(b))&&(!c.end||minutes(c.end)>minutes(b.start)))preferences++}}
 let gaps=0,transfers=0;for(const list of byDay.values()){list.sort((a,b)=>minutes(a.start)-minutes(b.start));for(let i=1;i<list.length;i++){gaps+=Math.max(0,minutes(list[i].start)-endMinute(list[i-1]));if(list[i].place!==list[i-1].place)transfers++}}
 const imbalance=[...loads.values()].reduce((s,n)=>s+n*n,0);return {blocks,groups,additionalDays:extra.size,gaps,imbalance,transfers,preferences,score:[blocks,groups,-extra.size,-gaps,-(imbalance+transfers*30+preferences*30)]};
}
export function planSession(project,{timeLimit=4000,nodeLimit=300000}={},onProgress=()=>{}){
 if(!Number.isFinite(timeLimit)||timeLimit<1||!Number.isInteger(nodeLimit)||nodeLimit<1)throw Error('Неверные пределы поиска');
 const p=structuredClone(project),s=p.session;if(!s)throw Error('Сначала импортируйте сессию');
 const before=sessionMetrics(p),baseline=ownExamDays(p),fixed=s.blocks.filter(b=>b.locked||b.manual),tasks=s.blocks.filter(b=>!b.locked&&!b.manual),fixedIDs=new Set(fixed.map(b=>b.id));
 tasks.forEach(b=>{b.teachers=[];b.reserve=false;b.origin='unassigned'});
 const incumbent=structuredClone(project);for(const b of incumbent.session.blocks)if(!b.locked&&!b.manual&&assignmentProblems(incumbent,b).length)b.teachers=[];const start=Date.now();let nodes=0,limited=false,best=structuredClone(incumbent.session.blocks),bestScore=sessionMetrics(incumbent).score,lastProgress=0;
 const sourceReasons=new Map();
 function domain(b){const out=[];if(b.kind==='consultation')for(const t of b.originalTeachers)out.push([t]);else if(b.originalTeachers.length===2)out.push([...b.originalTeachers]);else if(b.originalTeachers.length===1)for(const t of p.teachers)if(t.id!==b.originalTeachers[0])out.push([b.originalTeachers[0],t.id]);
  const reasons=new Set();const legal=out.filter(teachers=>{const problems=assignmentProblems(p,b,teachers,{ignoreOther:true});problems.forEach(x=>reasons.add(x));return !problems.length});
  if(!out.length)reasons.add(b.originalTeachers.length>2?'Компонента из трёх и более исходных преподавателей требует ручного решения':'Нет допустимых исходных преподавателей');
  sourceReasons.set(b.id,[...reasons]);
  return legal.sort((a,c)=>cost(b,a)-cost(b,c)||a.join().localeCompare(c.join()));
 }
 function cost(b,teachers){return teachers.reduce((n,t)=>n+(onsite(b)&&!baseline.has(t+'|'+b.date)?100000:0)+s.blocks.filter(x=>x.teachers.includes(t)).length,0)}
 const domains=new Map(tasks.map(b=>[b.id,domain(b)]));
 function compatible(b,teachers){return !s.blocks.some(other=>other.id!==b.id&&overlaps(b,other)&&teachers.some(t=>participants(other).includes(t)))}
 function dfs(remaining){nodes++;if(nodes>nodeLimit||Date.now()-start>timeLimit){limited=true;return}
  if(Date.now()-lastProgress>200){onProgress({nodes,remaining:remaining.length});lastProgress=Date.now()}
  const metric=sessionMetrics(p);if(compare(metric.score,bestScore)>0){bestScore=metric.score;best=structuredClone(s.blocks)}
  const possibleBlocks=metric.blocks+remaining.length,possibleGroups=metric.groups+remaining.reduce((n,b)=>n+b.eventIds.length,0);
  if(possibleBlocks<bestScore[0]||possibleBlocks===bestScore[0]&&possibleGroups<bestScore[1])return;
  if(possibleBlocks===bestScore[0]&&possibleGroups===bestScore[1]&&metric.additionalDays>-bestScore[2])return;
  if(!remaining.length)return;
  let chosen=null,choices=null;
  for(const b of remaining){const available=domains.get(b.id).filter(ts=>compatible(b,ts));if(choices==null||available.length<choices.length||available.length===choices.length&&b.eventIds.length>chosen.eventIds.length){chosen=b;choices=available}if(choices.length===0)break}
  const rest=remaining.filter(b=>b.id!==chosen.id);
  for(const teachers of choices){chosen.teachers=teachers;dfs(rest);chosen.teachers=[];if(limited)break}
  if(!limited)dfs(rest);
 }
 dfs(tasks);
 s.blocks=best;
 for(const b of s.blocks){if(fixedIDs.has(b.id))continue;b.reserve=onsite(b)&&b.teachers.some(t=>!baseline.has(t+'|'+b.date));b.origin=b.teachers.length?'automatic':'unassigned'}
 const after=sessionMetrics(p),diagnostics=sessionDiagnostics(p),unresolved=diagnostics.filter(d=>d.status==='conflict').map(d=>({...d,reasons:unique([...d.problems,...(sourceReasons.get(d.id)||[])])}));
 const changes=s.blocks.filter(b=>JSON.stringify(b)!==JSON.stringify(project.session.blocks.find(x=>x.id===b.id))).map(b=>({id:b.id,before:project.session.blocks.find(x=>x.id===b.id)?.teachers||[],after:b.teachers,reserve:b.reserve}));
 return {session:s,before,after,changes,unresolved,nodes,optimal:!limited,limited,algorithm:'Joint calendar constraint search with lexicographic branch-and-bound; no candidate truncation',elapsed:Date.now()-start};
}
