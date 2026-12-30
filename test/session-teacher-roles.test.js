import test from 'node:test';
import assert from 'node:assert/strict';
import {examGroupRole,examGroupLabels} from '../src/session-ui.js';

test('role is per original group, not first/second examiner or component union',()=>{
 const groups=[{id:'g1',code:'ТЕСТ-01-25'},{id:'g2',code:'ТЕСТ-02-25'}];
 const events=[{id:'e1',kind:'exam',group:'g1',originalTeachers:['a','b']},{id:'e2',kind:'exam',group:'g2',originalTeachers:['a','c']}];
 const b={eventIds:['e1','e2'],kind:'exam',originalTeachers:['a','b','c'],teachers:['b','a']};
 const p={groups,session:{events}};
 assert.equal(examGroupRole(events[0],'a'),'own');assert.equal(examGroupRole(events[0],'b'),'own');
 assert.equal(examGroupRole(events[1],'b'),'partner');assert.equal(examGroupRole(events[0],'c'),'partner');
 assert.match(examGroupLabels(p,b,'b'),/session-group-role own[^]*ТЕСТ-01-25[^]*session-group-role partner[^]*ТЕСТ-02-25/);
 assert.equal(examGroupRole({...events[0],originalTeachers:[]},'a'),'unknown');
 assert.equal(examGroupRole({...events[0],kind:'consultation'},'a'),'unknown');
 assert.equal(examGroupRole(events[0],null),'unknown');
 b.teachers=['a','b'];assert.match(examGroupLabels(p,b,'b'),/session-group-role own[^]*ТЕСТ-01-25[^]*session-group-role partner[^]*ТЕСТ-02-25/);
});
import {createSessionUI} from '../src/session-ui.js';
import {sessionFixture,event} from './session-fixture.js';
import {createSession,rebuildBlocks,decideBlock} from '../src/session-engine.js';
test('calendar and daily views render role badges on the correct teacher row',async()=>{
 let p=sessionFixture();
 p.session={...createSession(),academicYear:'2026/2027',period:{start:'2027-01-01',end:'2027-01-31'},events:[event('g1',['a','b']),event('g2',['a']),event('g3',['c'],'exam','2027-01-12','14:20'),event('g4',['b'],'consultation','2027-01-12','10:40')]};
 p.session=rebuildBlocks(p);
 for(const b of p.session.blocks)p=decideBlock(p,b.id,b.kind==='consultation'?['b']:b.start==='09:00'?['a','b']:['c','b'],'');
 const ui=createSessionUI({getProject:()=>p,render:()=>{},toast:message=>assert.fail(message)});
 const before=JSON.stringify(p);
 for(const mode of ['calendar','day']){
  await ui.action('view:'+mode);
  const html=ui.view();
  const row=html.match(/<tr><th>Бета Борис Борисович[^]*?<\/tr>/)?.[0];
  assert.ok(row);
  assert.equal((row.match(/session-group-role own/g)||[]).length,1);
  assert.equal((row.match(/session-group-role partner/g)||[]).length,2);
  assert.match(row,/session-group-role own[^]*ТЕСТ-01-25[^]*session-group-role partner[^]*ТЕСТ-02-25/);
  const consult=row.match(/<button class="session-event consultation[^]*?<\/button>/)?.[0];
  assert.ok(consult);assert.doesNotMatch(consult,/session-group-role/);
 }
 await ui.action('view:list');assert.doesNotMatch(ui.view(),/session-group-role/);
 assert.equal(JSON.stringify(p),before);
});
