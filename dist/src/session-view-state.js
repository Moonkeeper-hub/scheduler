// Session-only DOM state; no schedule or personal data leaves the browser.
export function captureSessionView(root=document){
 const page=root.querySelector('.session-page');if(!page)return null;
 const active=document.activeElement,form=active?.closest('form'),fields=el=>[...el.querySelectorAll('input,select,textarea')].map(e=>({name:e.name,id:e.id,value:e.value,checked:e.checked}));
 return {key:page.dataset.workspace,block:page.dataset.selected,revision:page.dataset.revision,x:window.scrollX,y:window.scrollY,grid:[...page.querySelectorAll('[data-scroll-key]')].map(el=>({key:el.dataset.scrollKey,x:el.scrollLeft,y:el.scrollTop})),details:[...page.querySelectorAll('details')].map((e,i)=>({key:e.id||e.dataset.detail||String(i),open:e.open})),focus:active&&page.contains(active)?{id:active.id,name:active.name,form:form?.id,action:active.dataset.action,instance:active.dataset.instance,inOverlay:!!active.closest('dialog'),start:active.selectionStart,end:active.selectionEnd}:null,form:form?.id,values:form?fields(form):[],forms:[...page.querySelectorAll('form')].map(el=>({id:el.id,values:fields(el)}))};
}
export function restoreSessionView(state,{restoreForm=true,restoreFocus=true}={}){
 if(!state)return;const page=document.querySelector('.session-page');if(!page)return;
 for(const v of state.grid){const el=[...page.querySelectorAll('[data-scroll-key]')].find(e=>e.dataset.scrollKey===v.key);if(el){el.scrollLeft=v.x;el.scrollTop=v.y}}
 for(const [i,el]of [...page.querySelectorAll('details')].entries()){const old=state.details.find(d=>d.key===(el.id||el.dataset.detail||String(i)));if(old)el.open=old.open}
 if(restoreForm&&state.block===page.dataset.selected&&state.revision===page.dataset.revision){for(const saved of state.forms||[]){const form=document.getElementById(saved.id);if(form)for(const v of saved.values){const el=[...form.elements].find(e=>v.name?e.name===v.name:e.id===v.id);if(el){el.value=v.value;el.checked=v.checked}}}}

 const f=state.focus;if(restoreFocus&&f){const scope=f.form?document.getElementById(f.form):page;const el=f.id?document.getElementById(f.id):[...(scope?.querySelectorAll('input,select,textarea,button,summary')||[])].find(e=>f.name?e.name===f.name:f.instance?e.dataset.instance===f.instance:f.action?e.dataset.action===f.action:false);if(el){el.focus({preventScroll:true});if(f.start!=null&&el.setSelectionRange)try{el.setSelectionRange(f.start,f.end)}catch{}}}
 window.scrollTo(state.x,state.y);
}
export function revealSessionCard(card){if(!card)return;const grid=card.closest('.session-grid');if(!grid)return;const r=card.getBoundingClientRect(),g=grid.getBoundingClientRect(),head=grid.querySelector('thead')?.getBoundingClientRect().height||0,left=grid.querySelector('tbody th')?.getBoundingClientRect().width||0;
 if(r.left>=g.left+left&&r.right<=g.right&&r.top>=g.top+head&&r.bottom<=g.bottom)return;
 grid.scrollTo({left:Math.max(0,grid.scrollLeft+r.left-g.left-(grid.clientWidth+left-r.width)/2),top:Math.max(0,grid.scrollTop+r.top-g.top-(grid.clientHeight+head-r.height)/2),behavior:'instant'});
}
