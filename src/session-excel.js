import {blockStatus,assignmentProblems,endMinute,minutes} from './session-engine.js';
import {ownExamDays} from './session-planner.js';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
const labels={ready:'Готово',conflict:'Конфликт',reserve:'Дополнительный приезд — согласовать',pending:'Не назначено'};
const teacher=(p,id)=>p.teachers.find(t=>t.id===id)?.name||'—';
const groups=(p,b)=>p.session.events.filter(e=>b.eventIds.includes(e.id)).map(e=>p.groups.find(g=>g.id===e.group)?.code||'?');
const type=b=>b.kind==='exam'?'ЭКЗ':'КОНС';
const clock=m=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
export function sessionSheets(p){const s=p.session,status=b=>labels[blockStatus(p,b)];
 const commissions=s.blocks.filter(b=>b.kind==='exam').flatMap(b=>s.events.filter(e=>b.eventIds.includes(e.id)).map(e=>({'ID блока':b.id,Группа:p.groups.find(g=>g.id===e.group)?.code,Дата:b.date,Начало:b.start,Окончание:clock(endMinute(b)),Пара:b.pair??'',Длительность:b.duration,Место:b.place,'Первоначальные преподаватели':e.originalTeachers.map(t=>teacher(p,t)).join(', '),'Экзаменатор 1':teacher(p,b.teachers[0]),'Должность 1':p.teachers.find(t=>t.id===b.teachers[0])?.position||'','Экзаменатор 2':teacher(p,b.teachers[1]),'Должность 2':p.teachers.find(t=>t.id===b.teachers[1])?.position||'',Статус:status(b),Закреплено:b.locked?'Да':'Нет'})));
 const consultations=s.blocks.filter(b=>b.kind==='consultation').map(b=>({'ID блока':b.id,Дата:b.date,Начало:b.start,Группы:groups(p,b).join(', '),Ведущий:teacher(p,b.teachers[0]),Место:'Дистанционно',Статус:status(b)}));
 const manual=s.blocks.filter(b=>b.manual||assignmentProblems(p,b).length).map(b=>({'ID блока':b.id,Дата:b.date,Начало:b.start,Группы:groups(p,b).join(', '),'Исходный состав':b.originalTeachers.map(t=>teacher(p,t)).join(', '),'Фактический состав':b.teachers.map(t=>teacher(p,t)).join(', '),Причина:b.reason||assignmentProblems(p,b).join('; '),Статус:status(b)}));
 const baseline=ownExamDays(p),extra=s.blocks.filter(b=>b.reserve).flatMap(b=>b.teachers.filter(t=>!baseline.has(t+'|'+b.date)).map(t=>({'ID блока':b.id,Дата:b.date,Начало:b.start,Преподаватель:teacher(p,t),Группы:groups(p,b).join(', '),Статус:labels.reserve})));
 return {'Сводка':[{Год:s.academicYear,Начало:s.period.start,Окончание:s.period.end,Блоков:s.blocks.length,Групп:new Set(s.events.map(e=>e.group)).size,Готово:s.blocks.filter(b=>blockStatus(p,b)==='ready').length,Конфликтов:s.blocks.filter(b=>blockStatus(p,b)==='conflict').length,'Дополнительные приезды':new Set(extra.map(x=>x.Дата+'|'+x.Преподаватель)).size}],'Календарь':[],'Комиссии':commissions,'Консультации':consultations,'Ручное решение':manual,'Дополнительные приезды':extra};
}
const col=n=>{let s='';for(n++;n;n=Math.floor((n-1)/26))s=String.fromCharCode(65+(n-1)%26)+s;return s};
export function sessionCalendarXML(p){const s=p.session,dates=[...new Set(s.events.map(e=>e.date))].sort(),rows=[],merges=[];let row=1;
 const cell=(r,c,v,style=0)=>`<c r="${col(c)}${r}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
 rows.push(`<row r="1" ht="36" customHeight="1">${cell(1,0,'Преподаватель',1)}${dates.map((d,i)=>cell(1,i+1,d.slice(8)+'.'+d.slice(5,7)+'.'+d.slice(0,4),1)).join('')}</row>`);
 for(const t of [...p.teachers].sort((a,b)=>a.name.localeCompare(b.name,'ru'))){const blocks=s.blocks.filter(b=>b.teachers.includes(t.id));if(!blocks.length)continue;
 const byDate=dates.map(date=>blocks.filter(b=>b.date===date)),maxConsult=Math.max(0,...byDate.map(list=>list.filter(b=>b.kind==='consultation').length));
 const split=maxConsult>1||byDate.some(list=>list.some(b=>b.kind==='exam')&&list.some(b=>b.kind==='consultation'));
 const consultRows=split?Math.max(1,maxConsult):0,hasExams=blocks.some(b=>b.kind==='exam'),height=split?consultRows+(hasExams?1:0):1,r=row+1;row+=height;
 const content=list=>list.sort((a,b)=>minutes(a.start)-minutes(b.start)).map(b=>`${b.start} ${type(b)}\n${groups(p,b).join(', ')}\n${b.place||'Место не указано'}${blockStatus(p,b)!=='ready'?'\n'+labels[blockStatus(p,b)]:''}`).join('\n\n');
 const style=list=>list.some(b=>blockStatus(p,b)==='conflict')?2:list.some(b=>b.reserve)?3:list.length&&list.every(b=>b.kind==='consultation')?4+Math.max(0,Math.min(6,list[0].pair-1)):0;
 const rowCells=Array.from({length:height},()=>[]);rowCells[0].push(cell(r,0,t.name));if(height>1)merges.push(`A${r}:A${r+height-1}`);
 byDate.forEach((all,i)=>{const consult=all.filter(b=>b.kind==='consultation').sort((a,b)=>minutes(a.start)-minutes(b.start)),exams=all.filter(b=>b.kind==='exam');
  if(!split||all.length<=1||!consult.length){rowCells[0].push(cell(r,i+1,content(all),style(all)));if(height>1)merges.push(`${col(i+1)}${r}:${col(i+1)}${r+height-1}`);return}
  consult.forEach((b,k)=>{rowCells[k].push(cell(r+k,i+1,content([b]),style([b])));if(k===consult.length-1){const end=exams.length?r+consultRows-1:r+height-1;if(end>r+k)merges.push(`${col(i+1)}${r+k}:${col(i+1)}${end}`)}});
  if(exams.length)rowCells[height-1].push(cell(r+height-1,i+1,content(exams),style(exams)));
 });
 rowCells.forEach((cells,k)=>rows.push(`<row r="${r+k}" ht="${height>1?75:100}" customHeight="1">${cells.join('')}</row>`));
 }

 return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane xSplit="1" ySplit="1" topLeftCell="B2" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="1" width="30" customWidth="1"/><col min="2" max="${Math.max(2,dates.length+1)}" width="28" customWidth="1"/></cols><sheetData>${rows.join('')}</sheetData>${merges.length?`<mergeCells count="${merges.length}">${merges.map(m=>`<mergeCell ref="${m}"/>`).join('')}</mergeCells>`:''}<pageMargins left="0.2" right="0.2" top="0.3" bottom="0.3" header="0.1" footer="0.1"/><pageSetup orientation="landscape"/></worksheet>`;
}
export function exportSessionExcel(p,{working=false}={}){if(!p.session)throw Error('Нет сессии');const X=window.XLSX,w=X.utils.book_new();for(const [name,rows]of Object.entries(sessionSheets(p))){const sheet=X.utils.json_to_sheet(rows);sheet['!cols']=Array.from({length:18},()=>({wch:26}));X.utils.book_append_sheet(w,sheet,name)}if(working){const json=JSON.stringify(p),rows=[];for(let i=0;i<json.length;i+=20000)rows.push({chunk:json.slice(i,i+20000)});X.utils.book_append_sheet(w,X.utils.json_to_sheet(rows),'_PROJECT');w.Workbook={Sheets:w.SheetNames.map(name=>({name,Hidden:name==='_PROJECT'?2:0}))}}
 const bytes=X.write(w,{bookType:'xlsx',type:'array'}),C=X.CFB,zip=C.read(Array.from(new Uint8Array(bytes)),{type:'array'}),enc=new TextEncoder();
 const colors=['FFFFFF','FFFFFF','FECACA','FED7AA','DBEAFE','D1FAE5','FEF3C7','E9D5FF','CFFAFE','FCE7F3','E2E8F0'];
 const styles=`<?xml version="1.0" encoding="UTF-8"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="${colors.length+1}"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${colors.slice(1).map(c=>`<fill><patternFill patternType="solid"><fgColor rgb="FF${c}"/><bgColor indexed="64"/></patternFill></fill>`).join('')}</fills><borders count="1"><border><left style="thin"/><right style="thin"/><top style="thin"/><bottom style="thin"/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${colors.length}">${colors.map((_,i)=>`<xf numFmtId="0" fontId="${i===1?1:0}" fillId="${i?i+1:0}" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>`).join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
 const replace=(path,data)=>{const n=zip.FullPaths.indexOf('Root Entry/'+path);if(n<0)throw Error('Повреждён контейнер Excel');const content=enc.encode(data);zip.FileIndex[n].content=content;zip.FileIndex[n].size=content.length};
 replace('xl/worksheets/sheet2.xml',sessionCalendarXML(p));replace('xl/styles.xml',styles);
 // Status fills on report rows as well as calendar entries.
 for(let i=0;i<w.SheetNames.length;i++){const name=w.SheetNames[i];if(name==='Календарь'||name==='_PROJECT')continue;const path='xl/worksheets/sheet'+(i+1)+'.xml',n=zip.FullPaths.indexOf('Root Entry/'+path),xml=new TextDecoder().decode(new Uint8Array(zip.FileIndex[n].content));const styled=xml.replace(/<row\b[^>]*>.*?<\/row>/gs,row=>{const style=/Конфликт/u.test(row)?2:/Дополнительный приезд/u.test(row)?3:0;return row.replace(/<c\b([^>]*)>/g,(_,a)=>'<c'+a.replace(/\s+s="[^"]*"/g,'')+` s="${style}">`)});replace(path,styled)}
 return C.write(zip,{type:'array',fileType:'zip',compression:true});
}
