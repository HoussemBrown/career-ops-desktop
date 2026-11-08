/* ---------- search + add modals ---------- */
const closeModal = () => $('#modal').classList.remove('open');
function openSearch(){
  const p = DATA.profile; const sel = new Set(p.countries);
  const titles = h('textarea',{rows:5},p.titles.join('\n')); const days = h('input',{type:'number',min:1,max:90,value:p.sinceDays}); const rem = h('input',{type:'checkbox'}); rem.checked=p.includeRemote;
  const sPortals = h('input',{type:'checkbox'}); sPortals.checked=p.sources.portals; const sAts = h('input',{type:'checkbox'}); sAts.checked=p.sources.atsFull; const model = h('input',{placeholder:'Leave empty to use your default model, or e.g. google/gemini-2.5-flash',value:p.model||''});
  const chips = DATA.countries.map(c=>{ const el=h('span',{class:'chip'+(sel.has(c.id)?' on':''),onclick:()=>{sel.has(c.id)?sel.delete(c.id):sel.add(c.id);el.classList.toggle('on');}},c.label); return el; });
  const collectProfile = () => ({titles:titles.value.split(/[\n,]+/).map(s=>s.trim()).filter(Boolean), countries:[...sel], sinceDays:+days.value, includeRemote:rem.checked, sources:{portals:sPortals.checked,atsFull:sAts.checked}, model:model.value.trim()});
  const save = async (run) => { const j=await api('/api/search-profile',{profile:collectProfile()}); if(!j.ok) return; DATA.profile=j.profile; if(run){ closeModal(); await startTask('search',{},'Batch search'); } else { toast('Saved'); closeModal(); } };
  $('#modalBox').replaceChildren(h('h3',{},'Batch search'),
    h('div',{class:'fld'},h('label',{},'Job titles to look for (one per line)'),titles),
    h('div',{class:'fld'},h('label',{},'Countries of interest (used to rank, and to filter if you untick "include remote")'),h('div',{class:'chips'},chips)),
    h('div',{class:'row'},h('label',{class:'small'},rem,' Include remote and unspecified locations (recommended: filter afterwards with the country cards)')),
    h('div',{class:'row'},h('label',{class:'small'},'Posted in the last ',days,' days')),
    h('div',{class:'row'},h('label',{class:'small'},sPortals,' Company career boards (fast, ~2 min)'),h('label',{class:'small'},sAts,' Full sweep of public job boards (~10 to 15 min)')),
    h('div',{class:'fld'},h('label',{},'AI model for ranking, evaluation and application materials (optional)'),model),
    h('div',{class:'small muted'},'Searches the public Greenhouse, Lever and Ashby boards plus your configured companies. LinkedIn is not scraped here, to protect your account. Results go to the Inbox; nothing is applied to.'),
    h('div',{class:'row',style:'margin-top:12px;justify-content:flex-end'},h('button',{onclick:closeModal},'Cancel'),h('button',{onclick:()=>save(false)},'Save'),h('button',{class:'pri',disabled:isRunning('search'),onclick:()=>save(true)},'Save and run search')));
  $('#modal').classList.add('open');
}
function openAdd(){
  const f = {}; const fld=(k,label,el)=>{f[k]=el;return h('div',{class:'fld'},h('label',{},label),el);};
  $('#modalBox').replaceChildren(h('h3',{},'Add a job to the tracker'),
    fld('company','Company *',h('input',{})), fld('role','Role *',h('input',{})), fld('url','Posting URL',h('input',{placeholder:'https://...'})), fld('location','Location (e.g. Toronto, Canada, Hybrid)',h('input',{})),
    fld('status','Status',h('select',{},DATA.states.map(s=>h('option',{value:s.label,selected:s.label==='Applied'},s.label)))), fld('date','Date',h('input',{type:'date',value:new Date().toISOString().slice(0,10)})), fld('note','Note',h('input',{})),
    h('div',{class:'small muted'},'Use this for applications you made outside the app, such as the ones LinkedIn lists but this app could not read.'),
    h('div',{class:'row',style:'margin-top:12px;justify-content:flex-end'},h('button',{onclick:closeModal},'Cancel'),h('button',{class:'pri',onclick:async()=>{ const body={}; for(const k in f) body[k]=f[k].value; const j=await api('/api/add',body); if(j.ok){toast('Added as #'+j.num);closeModal();await refreshState();} }},'Add')));
  $('#modal').classList.add('open');
}

