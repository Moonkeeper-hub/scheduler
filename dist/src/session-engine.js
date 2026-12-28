// Calendar session domain. No semester weekday restrictions are applied here.
import {times} from './engine.js';
export const sessionStarts=()=>times.map(x=>x.split('–')[0]);
export const norm=s=>String(s??'').normalize('NFC').toLocaleLowerCase('ru').replace(/ё/g,'е').replace(/\s+/g,' ').trim();
export const unique=a=>[...new Set(a.filter(Boolean))];
export function stableID(prefix,value){let h=2166136261;for(const c of value){h^=c.codePointAt(0);h=Math.imul(h,16777619)}return prefix+'-'+(h>>>0).toString(36)}
export function validDate(s){if(!/^\d{4}-\d{2}-\d{2}$/.test(s||''))return false;const d=new Date(s+'T12:00:00Z');return Number.isFinite(+d)&&d.toISOString().slice(0,10)===s}
export function minutes(s){const m=/^(\d{2}):(\d{2})$/.exec(s||'');if(!m||+m[1]>23||+m[2]>59)return NaN;return +m[1]*60 + +m[2]}
export function endMinute(b){const start=minutes(b.start);if(b.duration===1)return start+90;const last=(b.pair||0)+b.duration-1;return b.pair&&last<=7?minutes(times[last-1].split('–')[1]):start+90*b.duration}
export function overlaps(a,b){return a.date===b.date&&minutes(a.start)<endMinute(b)&&minutes(b.start)<endMinute(a)}
export function positionKind(position){const s=norm(position).replace(/[.]/g,'');if(/^(асс|ассистент)(\s|$)/u.test(s))return 'assistant';if(/^(?:(?:препод(?:аватель)?|старший преподаватель|ст\s*преп(?:одаватель)?|доц(?:ент)?|проф(?:ессор)?)(?:[\s,]|$)|зав\s*каф|заведующ)/u.test(s))return 'qualified';return 'unknown'}
export function createSession(){return {schema:1,academicYear:'',period:{start:'',end:''},events:[],blocks:[],imports:[],calendar:[],merges:[]}}
export function validateSession(s,p){if(!s||s.schema!==1||!Array.isArray(s.events)||!Array.isArray(s.blocks)||!Array.isArray(s.calendar)||!Array.isArray(s.imports)||!Array.isArray(s.merges)||typeof s.academicYear!=='string'||!s.period)throw Error('Некорректная сессия');
 for(const k of ['start','end'])if(s.period[k]&&!validDate(s.period[k]))throw Error('Некорректная граница сессии');if(s.period.start&&s.period.end&&s.period.start>s.period.end)throw Error('Период сессии перевёрнут');
 const groupIDs=new Set(p.groups.map(g=>g.id)),teachers=new Set(p.teachers.map(t=>t.id)),events=new Set(),blocks=new Set();
 if(s.events.length>20000||s.blocks.length>20000)throw Error('Слишком много событий сессии');
 for(const e of s.events){if(!e.id||events.has(e.id)||!groupIDs.has(e.group)||!['exam','consultation'].includes(e.kind)||!validDate(e.date)||!Number.isFinite(minutes(e.start))||!Number.isInteger(e.duration)||e.duration<1||e.duration>7||e.pair!=null&&(!Number.isInteger(e.pair)||e.pair<1||e.pair>7)||e.pair&&e.pair+e.duration-1>7||endMinute(e)>1440||!Array.isArray(e.originalTeachers)||e.originalTeachers.some(t=>!teachers.has(t)))throw Error('Повреждены события сессии');events.add(e.id)}
 const assignedEvents=new Set();for(const b of s.blocks){if(!b.id||blocks.has(b.id)||!Array.isArray(b.eventIds)||!b.eventIds.length||b.eventIds.some(id=>!events.has(id)||assignedEvents.has(id))||!Array.isArray(b.teachers)||b.teachers.some(id=>!teachers.has(id))||b.manual&&!b.reason?.trim()||!validDate(b.date)||!Number.isFinite(minutes(b.start))||!Number.isInteger(b.duration)||b.duration<1||b.duration>7||!Array.isArray(b.originalTeachers)||b.originalTeachers.some(t=>!teachers.has(t)))throw Error('Повреждены блоки сессии');if(s.events.filter(e=>b.eventIds.includes(e.id)).some(e=>e.date!==b.date||e.start!==b.start||e.kind!==b.kind))throw Error('Дата и время блока расходятся с источником');blocks.add(b.id);b.eventIds.forEach(id=>assignedEvents.add(id))}if(s.events.length&&assignedEvents.size!==s.events.length)throw Error('Часть событий не включена в блоки');
 for(const c of s.calendar)if(!teachers.has(c.teacher)||!validDate(c.date)||!['blocked','avoid'].includes(c.kind)||c.start&&!Number.isFinite(minutes(c.start))||c.end&&!Number.isFinite(minutes(c.end))||c.start&&c.end&&minutes(c.end)<=minutes(c.start))throw Error('Некорректная календарная недоступность');return s;
}
const slotKey=e=>[e.kind,e.date,e.start,e.kind==='consultation'?'all':e.duration].join('|');
export function rebuildBlocks(p,session=p.session){const s=structuredClone(session),parts=new Map();
 for(const e of s.events){const key=slotKey(e);if(!parts.has(key))parts.set(key,[]);parts.get(key).push(e)}
 const next=[];
 for(const events of parts.values()){
  const components=[];
  if(events[0].kind==='consultation')components.push(events);
  else{const rest=[...events];while(rest.length){const component=[rest.shift()];let changed=true;while(changed){changed=false;const teachers=new Set(component.flatMap(e=>e.originalTeachers));for(let i=rest.length-1;i>=0;i--){const joined=rest[i].originalTeachers.some(t=>teachers.has(t))||[...s.merges,...s.blocks.filter(b=>b.locked||b.manual).map(b=>b.eventIds)].some(m=>component.some(e=>m.includes(e.id))&&m.includes(rest[i].id));if(joined){component.push(...rest.splice(i,1));changed=true}}}components.push(component)}}
  for(const component of components){const eventIds=component.map(e=>e.id).sort(),original=unique(component.flatMap(e=>e.originalTeachers)),first=component[0],places=unique(component.map(e=>e.place));
   const exact=s.blocks.find(b=>b.eventIds.length===eventIds.length&&b.eventIds.every(id=>eventIds.includes(id)));
   const old=exact||s.blocks.find(b=>(b.locked||b.manual)&&b.eventIds.some(id=>eventIds.includes(id)));
   const shape={id:old?.id||stableID('block',eventIds.join('|')),kind:first.kind,eventIds,date:first.date,start:first.start,pair:first.pair,duration:Math.max(...component.map(e=>e.duration)),place:first.kind==='consultation'?'Дистанционно':places.length===1?places[0]:'',places,originalTeachers:original};
   shape.sourcePlace=shape.place;shape.sourceMissing=component.some(e=>e.sourceMissing);if(old&&(old.manual||old.locked))shape.place=old.place;const changed=old&&(['kind','date','start','duration'].some(k=>old[k]!==shape[k])||(old.sourcePlace??old.place)!==shape.sourcePlace||JSON.stringify([...old.originalTeachers].sort())!==JSON.stringify([...original].sort())||!exact);
   const teachers=old?old.teachers:shape.kind==='exam'&&original.length===2?original:[];
   const initialPair=!old&&shape.kind==='exam'&&original.length===2&&original.every(id=>positionKind(p.teachers.find(t=>t.id===id)?.position)!=='unknown')&&original.some(id=>positionKind(p.teachers.find(t=>t.id===id)?.position)==='qualified');
   next.push({...shape,teachers,locked:old?.locked||initialPair,manual:old?.manual||false,reason:old?.reason||'',sourceMissingReviewed:!!(old?.sourceMissingReviewed&&old.sourceMissing===shape.sourceMissing),origin:old?.origin||(initialPair?'source':'unassigned'),sourceChanged:!!(changed&&(old.locked||old.manual)),reserve:old?.reserve||false});
  }
 }
 s.blocks=next;const temp={...p,session:s};for(const b of s.blocks)if(b.origin==='source'&&!session?.blocks?.some(old=>old.id===b.id)&&assignmentProblems(temp,b).length)b.locked=false;return s;
}
export function blockEvents(p,b){return (p.session?.events||[]).filter(e=>b.eventIds.includes(e.id))}
export function calendarBlocked(s,t,b){return s.calendar.some(c=>c.teacher===t&&c.date===b.date&&c.kind==='blocked'&&(!c.start||minutes(c.start)<endMinute(b))&&(!c.end||minutes(c.end)>minutes(b.start)))}
export function participants(b){return b.kind==='exam'&&!b.manual?unique([...(b.teachers||[]),...b.originalTeachers]):b.teachers||[]}
export function assignmentProblems(p,b,teachers=b.teachers,{ignoreOther=false}={}){const problems=[],s=p.session;
 if(b.sourceChanged)problems.push('Источник изменил закреплённый блок: требуется ручная сверка');
 const events=blockEvents(p,b);if(events.some(e=>e.sourceMissing)&&!b.sourceMissingReviewed)problems.push('Событие отсутствует в повторном источнике: требуется сверка');
 if(events.some(e=>e.compositionMismatch)&&!b.manual)problems.push('Состав источника расходится с семестром: требуется ручная сверка');
 if(events.some(e=>e.timeMismatch)&&!events.every(e=>e.timeConfirmed))problems.push('Время не совпадает с номером пары: подтвердите исходное время');
 const n=b.kind==='exam'?2:1;if(teachers.length!==n||unique(teachers).length!==n)problems.push(b.kind==='exam'?'Нужны ровно два разных экзаменатора':'Нужен ровно один ведущий');
 const known=teachers.map(id=>p.teachers.find(t=>t.id===id));if(known.some(t=>!t))problems.push('Преподаватель не найден');if(known.some(t=>positionKind(t?.position)==='unknown'))problems.push('Неизвестная должность: проверьте справочник');
 if(b.kind==='exam'){
  if(known.length===2&&!known.some(t=>positionKind(t?.position)==='qualified'))problems.push('Два ассистента не могут составить комиссию');
  if(!b.manual){if(events.some(e=>e.split===true&&e.originalTeachers.length!==2||e.split===false&&e.originalTeachers.length!==1))problems.push('Состав группы не соответствует подтверждённому делению');if(b.originalTeachers.length>2)problems.push('Три и более обязательных преподавателя: ручное решение');if(!b.originalTeachers.length)problems.push('Не указаны исходные преподаватели');if(!b.originalTeachers.every(id=>teachers.includes(id)))problems.push('Не сохранены обязательные преподаватели')}
  else{if(!b.reason.trim())problems.push('Укажите причину ручного решения');if(!events.every(e=>e.originalTeachers.some(t=>teachers.includes(t))))problems.push('Для каждой группы сохраните хотя бы одного исходного преподавателя')}
  if(!b.place)problems.push('Уточните общую площадку экзамена');
 }else if(teachers.some(id=>!b.originalTeachers.includes(id)))problems.push('Ведущий должен быть из исходных консультаций');
 for(const id of teachers){if(calendarBlocked(s,id,b))problems.push('Календарная недоступность преподавателя');if(!ignoreOther&&s.blocks.some(other=>other.id!==b.id&&participants(other).includes(id)&&overlaps(b,other)))problems.push('Пересечение с другим экзаменом или консультацией')}
 return unique(problems);
}
export function blockStatus(p,b){const issues=assignmentProblems(p,b);if(!issues.length)return b.reserve?'reserve':'ready';if(!b.teachers.length){let choices=[];if(b.kind==='consultation')choices=b.originalTeachers.map(t=>[t]);else if(b.originalTeachers.length===2)choices=[b.originalTeachers];else if(b.originalTeachers.length===1)choices=p.teachers.filter(t=>t.id!==b.originalTeachers[0]).map(t=>[b.originalTeachers[0],t.id]);if(choices.some(ts=>!assignmentProblems(p,b,ts).length))return 'pending'}return 'conflict'}
export function sessionDiagnostics(p){return (p.session?.blocks||[]).map(b=>({id:b.id,status:blockStatus(p,b),problems:assignmentProblems(p,b)}))}
export function freeCandidates(p,b){return p.teachers.filter(t=>!calendarBlocked(p.session,t.id,b)&&!p.session.blocks.some(other=>other.id!==b.id&&participants(other).includes(t.id)&&overlaps(b,other))).map(t=>({...t,positionKind:positionKind(t.position),ownsExamToday:p.session.blocks.some(x=>x.kind==='exam'&&x.date===b.date&&(x.manual?x.teachers:x.originalTeachers).includes(t.id))})).sort((a,b)=>Number(b.ownsExamToday)-Number(a.ownsExamToday)||a.name.localeCompare(b.name,'ru'))}
export function decideBlock(p,id,teachers,reason,{place,lock=true}={}){const next=structuredClone(p),b=next.session.blocks.find(x=>x.id===id);if(!b)throw Error('Блок не найден');if(!reason?.trim())throw Error('Укажите причину ручного решения');
 b.teachers=teachers;b.reason=reason.trim();b.manual=true;b.locked=lock;b.origin='manual';b.sourceChanged=false;b.sourceMissingReviewed=true;b.reserve=false;if(place!=null)b.place=place;
 const issues=assignmentProblems(next,b);if(issues.length)throw Error(issues.join(' · '));next.session.decisions=[...(next.session.decisions||[]),{at:new Date().toISOString(),block:id,teachers:[...teachers],reason:b.reason}];return next;
}
export function mergeExamBlocks(p,firstID,secondID){const a=p.session.blocks.find(b=>b.id===firstID),b=p.session.blocks.find(b=>b.id===secondID);if(!a||!b||a.kind!=='exam'||b.kind!=='exam'||slotKey(a)!==slotKey(b)||!a.place||a.place!==b.place)throw Error('Объединять можно экзамены одного времени и площадки');
 const protectedBlocks=[a,b].filter(b=>b.manual||b.locked);const pair=protectedBlocks[0]?.teachers;
 if(pair&&(![a,b].every(x=>!x.teachers.length||JSON.stringify([...x.teachers].sort())===JSON.stringify([...pair].sort()))||![a,b].every(x=>x.originalTeachers.every(id=>pair.includes(id)))))throw Error('Составы закреплены по-разному. Сначала согласуйте общее ручное решение');
 const next=structuredClone(p);next.session.merges.push(unique([...a.eventIds,...b.eventIds]));next.session=rebuildBlocks(next);const merged=next.session.blocks.find(x=>x.eventIds.includes(a.eventIds[0]));if(pair){Object.assign(merged,{teachers:[...pair],locked:protectedBlocks.some(b=>b.locked),manual:protectedBlocks.some(b=>b.manual),reason:protectedBlocks.map(b=>b.reason).filter(Boolean).join('; '),sourceChanged:false});const issues=assignmentProblems(next,merged);if(issues.length)throw Error(issues.join(' · '))}return next}

export function mergeSuggestions(p,b){return p.session.blocks.filter(x=>x.id!==b.id&&x.kind==='exam'&&b.kind==='exam'&&slotKey(x)===slotKey(b)&&x.place&&x.place===b.place&&!x.eventIds.some(id=>b.eventIds.includes(id)))}
