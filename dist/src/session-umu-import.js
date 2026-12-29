import {norm,unique,validDate,minutes,sessionStarts,normalizePlace} from './session-engine.js';
import {previewSessionImport} from './session-import.js';
export const groupCode=s=>String(s??'').toUpperCase().replace(/[‐‑‒–—−]/g,'-').replace(/\s+/g,'');
const groupRE=/^[А-ЯЁA-Z]{2,12}-\d{1,4}-\d{2,4}$/u;
const months=['январь','февраль','март','апрель','май','июнь','июль','август','сентябрь','октябрь','ноябрь','декабрь'];
const type=s=>/^экзамен$/u.test(norm(s))?'exam':/^консультация$/u.test(norm(s))?'consultation':null;
export const umuRecordKey=e=>[e.source.file,e.source.sheet,e.source.cell,e.kind,e.groupCode,e.date,e.start].join('|');
export function parseSessionUMUBatch(files,options={}){
 const events=[],errors=[],warnings=[],recognized=[],headers=new Set(),targetGroups=new Set(),allGroups=new Set();
 const subjects=new Set([options.subject||'Иностранный язык',...(Array.isArray(options.aliases)?options.aliases:String(options.aliases||'').split(/[;\n]+/))].map(norm).filter(Boolean));
 const years=(options.academicYear||'').match(/\d{4}/g)?.map(Number)||[],period=options.period||{};
 const suffix=options.suffix|| (options.course&&years.length?String((years[0]-Number(options.course)+1)%100).padStart(2,'0'):'');
 const keepGroup=g=>!suffix||g.endsWith('-'+suffix);
 for(const {name,book} of files){let fileEvents=0,fileHeaders=0;for(const sheetName of book.SheetNames){const sh=book.Sheets[sheetName],X=window.XLSX,range=X.utils.decode_range(sh['!ref']||'A1');if(range.e.r>10000||range.e.c>1500){errors.push(name+': слишком большая таблица');continue}
  const anchors=new Map();for(const m of sh['!merges']||[])for(let r=m.s.r;r<=m.e.r;r++)for(let c=m.s.c;c<=m.e.c;c++)anchors.set(r+':'+c,m.s);
  const cell=(r,c)=>{const a=anchors.get(r+':'+c)||{r,c};return sh[X.utils.encode_cell(a)]?.v??''};
  const headerRows=[];for(let r=0;r<=range.e.r;r++){const pairs=[];for(let c=0;c<range.e.c;c++)if(norm(cell(r,c))==='месяц'&&norm(cell(r,c+1))==='число')pairs.push(c);if(pairs.length)headerRows.push({r,pairs})}
  if(!headerRows.length)continue;let count=0;
  for(let hi=0;hi<headerRows.length;hi++){const {r:hr,pairs}=headerRows[hi],last=headerRows[hi+1]?.r??range.e.r+1;
   for(let bi=0;bi<pairs.length;bi++){const mc=pairs[bi],dc=mc+1,end=pairs[bi+1]??range.e.c+1,groups=[];
    for(let c=dc+1;c<end;c++){const g=groupCode(cell(hr,c));if(groupRE.test(g)){headers.add(g);allGroups.add(g);fileHeaders++;if(keepGroup(g))groups.push({c,group:g})}}
    const dates=new Map();let year=+(period.start?.slice(0,4)||0),month=0,previous=0,dayCarry=null;
    for(let r=hr+1;r<last;r++){const m=months.indexOf(norm(cell(r,mc)).replace(/[\s.]+/g,''))+1;if(m){if(month&&month!==m)dayCarry=null;month=m;if(!year)year=years.length?(m>=9?years[0]:years.at(-1)):0;if(!previous&&period.start&&m>+period.start.slice(5,7)+6)year--;else if(!previous&&period.start&&period.end&&+period.end.slice(0,4)>+period.start.slice(0,4)&&m<+period.start.slice(5,7))year++;if(previous&&m<previous)year++;previous=m}
     const d=/^\s*(\d{1,2})(?:\s|$)/u.exec(String(cell(r,dc))),day=d?+d[1]:dayCarry;if(d)dayCarry=day;if(day&&month&&year){const date=year+'-'+String(month).padStart(2,'0')+'-'+String(day).padStart(2,'0');if(validDate(date))dates.set(r,date)}
    }
    for(const {c,group}of groups){const consumed=new Set();for(let r=hr+1;r<last;r++){const a=anchors.get(r+':'+c)||{r,c},key=a.r+':'+a.c;if(consumed.has(key))continue;const kind=type(cell(r,c));if(!kind)continue;consumed.add(key);
      const subject=String(cell(r+1,c)).trim();if(!subjects.has(norm(subject)))continue;targetGroups.add(group);
      const date=dates.get(r),time=String(cell(r,c+1)).trim(),tm=/^(\d{1,2})\s*[:.\-–—]\s*(\d{2})$/u.exec(time),start=tm?tm[1].padStart(2,'0')+':'+tm[2]:'';
      if(!date||!Number.isFinite(minutes(start))){errors.push(`${name} / ${sheetName} / ${X.utils.encode_cell({r,c})}: не распознаны дата или время`);continue}
      // Only the third row of THIS event/group. Never borrow a neighbouring subject's teacher.
      const literal=dates.get(r+2)===date&&!type(cell(r+2,c))?String(cell(r+2,c)).trim():'';
      const teacherNames=literal?literal.split(/[;\n]+/).map(s=>s.trim()).filter(Boolean):[],source={file:name,sheet:sheetName,cell:X.utils.encode_cell({r,c}),text:JSON.stringify({kind:cell(r,c),group,subject,date,time,place:cell(r,c+2),teachers:literal}),type:'umu'};
      const actualStart=options.correct1220===false?start:start==='12:20'?'12:40':start;
      const event={sourceType:'umu',kind,date,start:actualStart,sourceStart:start,timeCorrection:actualStart!==start?{from:start,to:actualStart,reason:'Составитель подтвердил: пары в 12:20 нет, правильное начало 12:40'}:null,pair:sessionStarts().indexOf(actualStart)+1||null,duration:1,groupCode:group,subject,literalTeacherNames:teacherNames,teacherNames:[],place:kind==='consultation'?'Дистанционно':String(cell(r,c+2)).trim(),source};event.recordKey=umuRecordKey(event);events.push(event);count++;fileEvents++;
    }}
   }
  }
  recognized.push({file:name,sheet:sheetName,events:count});
 }if(!fileHeaders)errors.push(name+': заголовки УМУ не найдены');if(!fileEvents)warnings.push(name+': нет событий выбранной дисциплины/курса')}
 const uniqueEvents=new Map();for(const e of events)uniqueEvents.set([e.kind,e.groupCode,e.date,e.start,normalizePlace(e.place)].join('|'),e);
 return {events,errors,warnings,sourceFiles:files.map(f=>f.name),recognized,allGroups:[...allGroups],targetGroups:[...targetGroups],withoutSubject:[...allGroups].filter(g=>keepGroup(g)&&!targetGroups.has(g)),priority:'umu-batch',counts:{headerGroups:headers.size,targetGroups:targetGroups.size,events:uniqueEvents.size,exams:[...uniqueEvents.values()].filter(e=>e.kind==='exam').length,consultations:[...uniqueEvents.values()].filter(e=>e.kind==='consultation').length,nonstandard:[...uniqueEvents.values()].filter(e=>!e.pair).length,sourceNonstandard:[...uniqueEvents.values()].filter(e=>!sessionStarts().includes(e.sourceStart)).length,timeCorrections:[...uniqueEvents.values()].filter(e=>e.timeCorrection).length},subjects:[...subjects],suffix};
}
function savedExclusions(history){const excluded=new Set();for(const item of history){for(const key of excluded)if((item.files||[]).some(file=>key.startsWith(file+'|')))excluded.delete(key);for(const key of item.excludedRecords||[])excluded.add(key)}return [...excluded]}
function teacherIDs(p,names){return names.map(name=>{const exact=p.teachers.filter(t=>norm(t.name)===norm(name)||t.id===name);if(exact.length===1)return exact[0].id;const signature=s=>norm(s).replace(/[.,]/g,' ').split(/\s+/).filter(Boolean).map((s,i)=>i?s[0]:s).join(' '),matches=p.teachers.filter(t=>signature(t.name)===signature(name));return matches.length===1?matches[0].id:null})}
export function previewSessionUMUImport(project,parsed,options={}){
 const history=(project.session?.imports||[]).filter(i=>i.priority==='umu-batch'),savedMappings=Object.assign({},...history.map(i=>i.groupMappings||{})),mappings={...savedMappings,...(options.mappings||{})},savedExcluded=savedExclusions(history),excluded=new Set(options.excluded??savedExcluded),approved=options.unassignedApproved??history.at(-1)?.unassignedApproved??[],unresolvedGroups=[],missingAssignments=[],literalUnknown=[],conflicts=[],events=[];
 for(const e of parsed.events){if(excluded.has(e.recordKey)||mappings[e.groupCode]==='exclude')continue;const matches=project.groups.filter(g=>groupCode(g.code)===e.groupCode),mapped=project.groups.find(g=>g.id===mappings[e.groupCode]),g=mapped||matches.length===1&&matches[0];
  if(!g&&!['create'].includes(mappings[e.groupCode]))unresolvedGroups.push(e.groupCode);
  if(g&&!project.assignments.some(a=>a.group===g.id)&&!['keep','create'].includes(mappings[e.groupCode])&&!approved.includes(e.groupCode))missingAssignments.push(e.groupCode);
  const literal=teacherIDs(project,e.literalTeacherNames);if(literal.some(id=>!id))literalUnknown.push(...e.literalTeacherNames.filter((_,i)=>!literal[i]));
  events.push({...e,groupCode:g?groupCode(g.code):e.groupCode,umuGroupCode:e.groupCode,literalTeacherIds:literal.filter(Boolean),unknownLiteralTeachers:literal.some(id=>!id)});
 }
 const byGroup=new Map();for(const e of events){const key=e.kind+'|'+e.groupCode;if(!byGroup.has(key))byGroup.set(key,[]);byGroup.get(key).push(e)}
 for(const [key,es]of byGroup){const slots=new Set(es.map(e=>[e.date,e.start,normalizePlace(e.place)].join('|')));if(slots.size>1)conflicts.push({key,events:es,reason:'Разные дата, время или площадка одной группы: исключите лишние строки после сверки'})}
 const priorDifferences=[];for(const e of events){const g=project.groups.find(g=>groupCode(g.code)===e.groupCode);if(!g)continue;const prior=project.session?.events?.filter(old=>old.group===g.id&&old.kind===e.kind&&(old.date!==e.date||old.start!==e.start||normalizePlace(old.place)!==normalizePlace(e.place)))||[];if(prior.length){priorDifferences.push({group:g.code,incoming:{date:e.date,start:e.start,place:e.place},previous:prior.map(old=>({id:old.id,date:old.date,start:old.start,place:old.place}))});e.sourceConflict=true}}
 const ignored=project.session?.events?.filter(old=>mappings[groupCode(project.groups.find(g=>g.id===old.group)?.code)]==='exclude'||parsed.events.some(e=>excluded.has(e.recordKey)&&e.kind===old.kind&&e.date===old.date&&e.start===old.start&&e.groupCode===groupCode(project.groups.find(g=>g.id===old.group)?.code))).map(e=>e.id)||[];
 const result=previewSessionImport(project,{...parsed,events},{...options,ignoreMissingEvents:ignored});
 Object.assign(result.project.session.imports.at(-1),{groupMappings:mappings,excludedRecords:[...excluded],unassignedApproved:approved});
 if(priorDifferences.length&&!options.acceptSourceChanges)result.errors.push('Подтвердите просмотр расхождений с текущим расписанием; оба источника будут сохранены для сверки');
 result.errors.push(...conflicts.map(c=>c.reason+': '+c.events[0].groupCode));
 // Unknown groups/assignments require an explicit choice, before any project mutation.
 if(unresolvedGroups.length)result.errors.push('Сопоставьте, исключите или явно создайте неизвестные группы');if(missingAssignments.length)result.errors.push('Подтвердите импорт групп без исходных назначений либо исключите их');
 const target=new Set(events.map(e=>e.groupCode));const present=new Set(parsed.allGroups);
 return {...result,priorDifferences,resolvedMappings:mappings,resolvedUnassigned:approved,resolvedExcluded:[...excluded],umu:true,parsed,recognized:parsed.recognized,counts:parsed.counts,selectedCounts:{events:new Set(events.map(e=>[e.kind,e.groupCode,e.date,e.start].join('|'))).size,groups:target.size},unresolvedGroups:unique(unresolvedGroups),missingAssignments:unique(missingAssignments),literalUnknown:unique(literalUnknown),conflicts,withoutSubject:parsed.withoutSubject,absentProjectGroups:project.groups.filter(g=>!present.has(groupCode(g.code))).map(g=>g.code)};
}
