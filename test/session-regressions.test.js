import {test} from 'node:test';import assert from 'node:assert/strict';
import {sessionFixture,event} from './session-fixture.js';
import {createSession,rebuildBlocks,splitExamBlock,assignmentProblems,normalizePlace,positionKind,decideBlock,acknowledgeSource,mergeExamBlocks,mergeSuggestions} from '../src/session-engine.js';
import {parseSessionRows,previewSessionImport} from '../src/session-import.js';import {planSession} from '../src/session-planner.js';import {validate} from '../src/engine.js';
const make=events=>{const p=sessionFixture();p.teachers.push({...p.teachers[3],id:'e',name:'Эпсилон Елена Евгеньевна'});p.session={...createSession(),events};p.session=rebuildBlocks(p);return p};
function split(p){return splitExamBlock(p,p.session.blocks[0].id,[{eventIds:[p.session.events[0].id],teachers:['b','d'],reason:'Оставлен Б, А заменён на Г'},{eventIds:[p.session.events[1].id],teachers:['c','e'],reason:'Оставлен В, А заменён на Д'}],'Исходный преподаватель одновременно в двух комиссиях')}
test('regression 1: split A+B/A+C into B+D/C+E atomically, retaining provenance and independent fences',()=>{
 const p=make([event('g1',['a','b']),event('g2',['a','c'])]),next=split(p);assert.equal(next.session.blocks.length,2);assert.deepEqual(next.session.events,p.session.events);assert.ok(next.session.blocks.every(b=>b.manual&&b.locked&&b.reason&&b.splitId));for(const b of next.session.blocks)assert.deepEqual(assignmentProblems(next,b),[]);validate(next);
 const rebuilt={...next,session:rebuildBlocks(next)};assert.deepEqual(rebuilt.session.blocks.map(b=>b.teachers).sort(),[['b','d'],['c','e']]);assert.equal(mergeSuggestions(next,next.session.blocks[0]).length,0);assert.throws(()=>mergeExamBlocks(next,...next.session.blocks.map(b=>b.id)),/независимыми/);
 const r=planSession(rebuilt);assert.deepEqual(r.session.blocks.map(b=>b.teachers),rebuilt.session.blocks.map(b=>b.teachers));assert.equal(r.after.examGroups,2);
 const raw=parseSessionRows([{Дата:'2027-01-12',Тип:'ЭКЗ',Группа:'ТЕСТ-01-25',Преподаватели:'a,b',Время:'09:00',Место:'Площадка А'},{Дата:'2027-01-12',Тип:'ЭКЗ',Группа:'ТЕСТ-02-25',Преподаватели:'a,c',Время:'09:00',Место:'Площадка А'}],{filename:'anonymous.xlsx'});
 const imported=previewSessionImport(next,raw).project;assert.equal(imported.session.blocks.length,2);assert.deepEqual(imported.session.blocks.map(b=>b.teachers).sort(),[['b','d'],['c','e']]);assert.ok(imported.session.blocks.every(b=>!b.sourceChanged));assert.deepEqual(imported.session.splits,next.session.splits);
});
test('regression 1: reject dropped groups, repeated events, missing original, unknown role and overlapping child pairs without mutating parent',()=>{
 const p=make([event('g1',['a','b']),event('g2',['a','c'])]),before=JSON.stringify(p),id=p.session.blocks[0].id;
 for(const parts of [[{eventIds:[p.session.events[0].id],teachers:['b','d']}],[{eventIds:[p.session.events[0].id],teachers:['b','d']},{eventIds:[p.session.events[0].id],teachers:['c','e']}],[{eventIds:[p.session.events[0].id],teachers:['d','e']},{eventIds:[p.session.events[1].id],teachers:['c','a']}],[{eventIds:[p.session.events[0].id],teachers:['b','d']},{eventIds:[p.session.events[1].id],teachers:['c','d']}]])assert.throws(()=>splitExamBlock(p,id,parts,'Причина'));
 assert.equal(JSON.stringify(p),before);p.teachers.find(t=>t.id==='d').position='неизвестно';assert.throws(()=>split(p),/должность/);
});
test('regression 2: normalize venue comparison only, preserve all original texts; real role abbreviations',()=>{
 for(const position of ['преп.','Преп.','ст.препод.','ст. препод.','ст.преп.','старший преподаватель'])assert.equal(positionKind(position),'qualified',position);
 assert.equal(positionKind('асс.'),'assistant');assert.equal(positionKind('лаборант'),'unknown');
 const places=['кафедра  (В-78)',' КАФЕДРА [В – 78] ','кафедра В‑78'];assert.equal(new Set(places.map(normalizePlace)).size,1);assert.notEqual(normalizePlace('кафедра В-78'),normalizePlace('кафедра В-79'));
 const p=sessionFixture(),rows=places.map((Место,i)=>({Дата:'2027-01-12',Тип:'ЭКЗ',Группа:'ТЕСТ-01-25',Преподаватели:i?'b':'a',Время:'09:00',Место})),parsed=parseSessionRows(rows),r=previewSessionImport(p,parsed);assert.equal(r.project.session.events.length,1);assert.ok(r.project.session.blocks[0].place);assert.deepEqual(r.project.session.events[0].placeOriginals,places.map(s=>s.trim()));assert.equal(r.project.session.events[0].sources.length,3);
});
test('regression 3: source-change flag survives repeated same-file imports and planning until explicit acknowledgement',()=>{
 const p=make([event('g1',['a','b'])]);const id=p.session.blocks[0].id;let next=decideBlock(p,id,['a','b'],'Проверено');
 const parsed=parseSessionRows([{Дата:'2027-01-12',Тип:'ЭКЗ',Группа:'ТЕСТ-01-25',Преподаватели:'a,b',Время:'09:00',Место:'Другая площадка'}],{filename:'anonymous.xlsx'});
 next=previewSessionImport(next,parsed).project;assert.ok(next.session.blocks[0].sourceChanged);next=previewSessionImport(next,parsed).project;assert.ok(next.session.blocks[0].sourceChanged);next.session=planSession(next).session;assert.ok(next.session.blocks[0].sourceChanged);assert.ok(assignmentProblems(next,next.session.blocks[0]).some(s=>s.includes('Источник')));
 next=acknowledgeSource(next,id,'Исправление площадки сверено; ручная площадка оставлена');assert.ok(!next.session.blocks[0].sourceChanged);next=previewSessionImport(next,parsed).project;assert.ok(!next.session.blocks[0].sourceChanged);assert.ok(next.session.blocks[0].sourceAcknowledged.reason);
});
test('regression 4: daily feasibility covers all dates before cost optimization can exhaust budget',()=>{
 const p=make([]);p.session.events=[];for(let i=1;i<=20;i++){const date='2027-01-'+String(i).padStart(2,'0');p.session.events.push(event('g1',['a'],'exam',date),event('g2',['c'],'exam',date),event('g3',['a','b'],'consultation',date,'12:40'))}p.session=rebuildBlocks(p);
 const r=planSession(p,{timeLimit:1000,nodeLimit:20000});assert.equal(r.after.examGroups,40);assert.equal(r.after.consultations,20);assert.equal(r.unresolved.length,0);assert.equal(r.days.length,20);const next={...p,session:r.session};r.session.blocks.forEach(b=>assert.deepEqual(assignmentProblems(next,b),[]));assert.deepEqual(r.session.events,p.session.events);
});
test('regression 4: unresolved includes pending blocks under an exhausted budget, and repeated plan keeps incumbent coverage',()=>{
 const p=make([event()]),r=planSession(p,{timeLimit:1000,nodeLimit:1});assert.equal(r.unresolved.length,r.session.blocks.filter(b=>!b.teachers.length).length);assert.ok(r.limited);const full=planSession(p);p.session=full.session;const short=planSession(p,{timeLimit:1000,nodeLimit:1});assert.ok(short.after.examGroups>=full.after.examGroups);
});
test('regression 3: changing per-group source teachers with unchanged component union still requires acknowledgement',()=>{
 let p=make([event('g1',['a','b']),event('g2',['a','c'])]);p=decideBlock(p,p.session.blocks[0].id,['a','d'],'Общая ручная комиссия');
 const events=structuredClone(p.session.events);events[0].originalTeachers=['a','c'];events[0].sourceTeachers=['a','c'];events[1].originalTeachers=['a','b'];events[1].sourceTeachers=['a','b'];const changed=rebuildBlocks(p,{...p.session,events});assert.ok(changed.blocks[0].sourceChanged);assert.ok(rebuildBlocks({...p,session:changed}).blocks[0].sourceChanged);
});
test('regression 2: cosmetic source venue changes neither erase manual venue nor trigger source-change review',()=>{
 let p=make([event('g1',['a','b'],'exam',undefined,undefined,{place:'кафедра (В-78)'})]);p=decideBlock(p,p.session.blocks[0].id,['a','b'],'Подтверждена комиссия');const events=structuredClone(p.session.events);events[0].place=' КАФЕДРА [В – 78] ';p.session=rebuildBlocks(p,{...p.session,events});assert.equal(p.session.blocks[0].place,'кафедра (В-78)');assert.ok(!p.session.blocks[0].sourceChanged);
});
test('regression 1: independent child source venues remain stable after splitting a component with different venues',()=>{
 const p=make([event('g1',['a','b'],'exam',undefined,undefined,{place:'Площадка А'}),event('g2',['a','c'],'exam',undefined,undefined,{place:'Площадка Б'})]),next=splitExamBlock(p,p.session.blocks[0].id,[{eventIds:[p.session.events[0].id],teachers:['b','d'],place:'Площадка А'},{eventIds:[p.session.events[1].id],teachers:['c','e'],place:'Площадка Б'}],'Разные площадки, замена общего преподавателя');const rebuilt=rebuildBlocks(next);assert.ok(rebuilt.blocks.every(b=>!b.sourceChanged));assert.deepEqual(rebuilt.blocks.map(b=>b.sourcePlace).sort(),['Площадка А','Площадка Б']);
});
