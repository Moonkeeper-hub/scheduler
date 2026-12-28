// Local-only acceptance check. Never add input workbooks, directories or output
// projects containing real names to Git. Usage: node tools/session-matrix-check.mjs
// /private/corrected.xlsx /private/roles.xlsx [time-limit-ms]
import fs from 'node:fs/promises';import vm from 'node:vm';import assert from 'node:assert/strict';
import {parseSessionBook,previewSessionImport} from '../src/session-import.js';
import {positionKind,overlaps,assignmentProblems,rebuildBlocks} from '../src/session-engine.js';
import {planSession} from '../src/session-planner.js';import {exportSessionExcel} from '../src/session-excel.js';import {readFile} from '../src/io.js';
const [matrixPath,rolesPath,limit='5000']=process.argv.slice(2);if(!matrixPath||!rolesPath)throw Error('Provide local corrected matrix and teacher-role workbook paths');
const ctx={};vm.createContext(ctx);vm.runInContext(await fs.readFile(new URL('../public/vendor/xlsx.full.min.js',import.meta.url),'utf8'),ctx);globalThis.window={XLSX:ctx.XLSX};const X=ctx.XLSX;
const matrix=X.read(await fs.readFile(matrixPath),{type:'array'}),rolesBook=X.read(await fs.readFile(rolesPath),{type:'array'}),rows=X.utils.sheet_to_json(rolesBook.Sheets['Календарь']||rolesBook.Sheets['Преподаватели'],{header:1}),header=rows.shift(),nameColumn=header.findIndex(v=>/^(преподаватель|фио)$/iu.test(String(v))),roleColumn=header.findIndex(v=>/^должность$/iu.test(String(v)));
assert.ok(nameColumn>=0&&roleColumn>=0,'Teacher-role columns are required; roles must never be invented');
const roles=rows.filter(r=>r[nameColumn]&&r[roleColumn]);const project={schema:1,title:'Local acceptance',teachers:roles.map((r,i)=>({id:'local-t'+i,name:r[nameColumn],position:r[roleColumn],blocked:[],avoid:[],wants:[]})),groups:[],assignments:[],rooms:[]};
const options={academicYear:'2026/2027',period:{start:'2027-01-01',end:'2027-02-01'},filename:'local-matrix.xlsx'},parsed=parseSessionBook(matrix,options),preview=previewSessionImport(project,parsed,options);
assert.equal(preview.errors.length,0,'Import preview has errors');const p=preview.project;assert.ok(p.teachers.every(t=>positionKind(t.position)!=='unknown'),'Review unknown positions before measuring coverage');
const complex=p.session.blocks.filter(b=>b.kind==='exam'&&b.originalTeachers.length>2),examGroups=p.session.events.filter(e=>e.kind==='exam').length,consultations=p.session.blocks.filter(b=>b.kind==='consultation').length;
assert.equal(examGroups,233);assert.equal(consultations,26);assert.equal(complex.length,8);assert.equal(complex.reduce((n,b)=>n+b.eventIds.length,0),26);
const result=planSession(p,{timeLimit:+limit,nodeLimit:1500000}),next={...p,session:result.session};
assert.ok(result.after.examGroups>=207,'Exam coverage below target');assert.equal(result.after.consultations,26);assert.ok(result.after.additionalDays<=65,'Additional teacher-days above target');
let collisions=0;for(let i=0;i<next.session.blocks.length;i++)for(let j=i+1;j<next.session.blocks.length;j++){const a=next.session.blocks[i],b=next.session.blocks[j];if(a.teachers.length&&b.teachers.length&&overlaps(a,b)&&a.teachers.some(t=>b.teachers.includes(t)))collisions++}assert.equal(collisions,0);
for(const b of next.session.blocks.filter(b=>b.teachers.length))assert.deepEqual(assignmentProblems(next,b),[]);
assert.deepEqual(next.session.events,p.session.events);assert.ok(next.session.events.some(e=>e.date==='2027-02-01'));
const repeated=previewSessionImport(next,parsed,options).project;assert.equal(repeated.session.events.length,next.session.events.length);assert.deepEqual(repeated.session.blocks.map(b=>b.id),next.session.blocks.map(b=>b.id));
const bytes=exportSessionExcel(next,{working:true}),restored=(await readFile({name:'working.xlsx',size:bytes.byteLength,arrayBuffer:async()=>bytes})).project;assert.deepEqual(restored,next);assert.deepEqual(rebuildBlocks(restored).blocks,next.session.blocks);
const publicBook=X.read(exportSessionExcel(next),{type:'array'});assert.equal(publicBook.Sheets._PROJECT,undefined);
console.log(JSON.stringify({passed:true,examGroups,consultationSlots:consultations,complexComponents:complex.length,complexGroups:26,coveredExamGroups:result.after.examGroups,coveredConsultations:result.after.consultations,additionalTeacherDays:result.after.additionalDays,unresolvedBlocks:result.unresolved.length,unresolvedExamGroups:result.after.unresolvedExamGroups,collisions,exactDateTimePreserved:true,reimport:true,workingExcel:true,publicExcel:true,limited:result.limited,nodes:result.nodes,elapsed:result.elapsed},null,2));
