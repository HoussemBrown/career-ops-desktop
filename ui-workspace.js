/* ---------- application workspace: preview, edit, regenerate ---------- */
const ws = {open:false, num:null, tab:'cv', data:null, draft:null, pf:null, dirty:false, error:'', comments:{cv:'',letter:'',portfolio:''}, busy:''};
const stamp = (n) => n ? new Date(n).toLocaleString() : '';
async function loadWs(keepEdits){
  if(!LIVE||ws.num==null) return;
  try{
    const d = await (await fetch('/api/workspace?num='+ws.num)).json(); if(d.error) return;
    const first = !ws.data; ws.data = d;
    if(!keepEdits || !ws.dirty || first){ ws.draft = d.letterDraft ? JSON.parse(JSON.stringify(d.letterDraft)) : null; ws.pf = initPf(d); ws.dirty=false; }
    paintWs();
  }catch{ /* ignore */ }
}
function initPf(d){
  const pl = d.portfolioPayload || {projects:[]}; const used = new Set(); const items = [];
  for(const p of pl.projects||[]){ const lib = d.library.find(x=>x.id===p.id); if(!lib) continue; used.add(p.id); items.push({id:p.id, on:true, why:p.whyRelevant||'', images:(p.images && p.images.length) ? [...p.images] : lib.images.slice(0,12).map(i=>i.rel)}); }
  for(const lib of d.library) if(!used.has(lib.id)) items.push({id:lib.id, on:false, why:'', images:[]});
  return {headline:pl.headline||'', items, links:(pl.links||[]).map(l=>(l.label&&l.label!==l.url?l.label+' | ':'')+l.url).join('\n')};
}
async function openWorkspace(num, tab){ ws.num=num; ws.tab=tab||'cv'; ws.data=null; ws.error=''; ws.open=true; $('#ws').classList.add('open'); paintWs(); await loadWs(false); }
function closeWorkspace(){ ws.open=false; $('#ws').classList.remove('open'); }
const dirty = () => { ws.dirty=true; };
// Phones cannot show a PDF inside the page, so there the preview is a button that opens the phone's PDF viewer.
const frame = (rel, at) => !rel ? null : DATA.remote
  ? h('div',{class:'nopreview'}, h('p',{},'Opens full screen in the app. Pinch or double-tap to zoom; Save keeps a copy in Downloads.'), h('button',{class:'btn primary big',onclick:()=>openFile(rel)},'View the PDF'))
  : h('iframe',{src:'/file?p='+encodeURIComponent(rel)+'&v='+Math.round(at||0)+'#view=FitH'});
const wsRunning = (kind) => isRunning('regen', kind+ws.num) || (kind==='all' && isRunning('prepare','row'+ws.num));
function area(label, obj, key, rows){ const t = h('textarea',{rows:rows||3,oninput:e=>{obj[key]=e.target.value;dirty();}}); t.value = obj[key]||''; return h('div',{style:'margin:6px 0'}, h('div',{class:'small muted'},label), t); }
function regenBox(kind, label){
  const busy = wsRunning(kind); const t = h('textarea',{rows:3,placeholder:'Tell the AI what to change, e.g. "make it shorter, lead with the automation work, drop the older project". Leave empty for a fresh attempt.',oninput:e=>{ws.comments[kind]=e.target.value;}}); t.value=ws.comments[kind]||'';
  return h('div',{class:'box'}, h('div',{class:'small muted'},'Regenerate with the AI (uses your extra sources too)'), t,
    h('div',{class:'row'}, h('button',{class:'pri',disabled:busy,onclick:async()=>{ const j=await api('/api/task/regen',{num:ws.num,kind,comments:ws.comments[kind]}); if(j.ok){ toast('The AI is rewriting the '+label+'. Watch Activity for progress.'); await pollTasks(); paintWs(); } }}, busy?'Rewriting...':'Regenerate '+label), busy?h('a',{onclick:openActivity},'See progress'):null));
}
// Save this document's choices as a reusable template, or start this application from a saved one.
function templateBox(kind, label){
  const d=ws.data, mine=(d.templates||[]).filter(t=>t.kind===kind), has=d.hasData&&d.hasData[kind]; ws.tplName=ws.tplName||{};
  const name=h('input',{placeholder:'Template name, e.g. "Senior role - concise"',value:ws.tplName[kind]||'',oninput:e=>{ws.tplName[kind]=e.target.value;}});
  const use=async(t)=>{
    const how={cv:'The AI will rewrite this application\'s CV starting from the template.',letter:'This replaces the current letter draft (the old one is kept in earlier versions). Update anything that names the company.',portfolio:'The portfolio is rebuilt right away from the template\'s projects, images and wording.'}[kind];
    if(!confirm(`Use "${t.name}" for ${d.company}?\n\n${how}`)) return;
    const j=await api('/api/ws/template-apply',{num:ws.num,kind,id:t.id});
    if(!j.ok) return;
    if(j.regen){ const r=await api('/api/task/regen',{num:ws.num,kind:'cv',comments:j.comments}); if(r.ok){ toast('The AI is rewriting the CV from your template. Watch Activity for progress.'); await pollTasks(); } }
    else { toast('Template applied'); await refreshState(); }
    await loadWs(false);
  };
  return h('div',{class:'box'}, h('div',{class:'small muted'},`Reusable templates for the ${label}`),
    h('div',{class:'small muted',style:'margin:2px 0 6px'},'Save this one so you can start a future application from it. Templates keep the structure and choices, not the job it was written for.'),
    h('div',{class:'row'}, name, h('button',{disabled:!has,title:has?'':`Create or regenerate the ${label} first`,onclick:async()=>{ const j=await api('/api/ws/template-save',{num:ws.num,kind,name:ws.tplName[kind]||''}); if(j.ok){ ws.tplName[kind]=''; toast(`Saved as template "${j.name}"`); await loadWs(true); } }},'Save as template')),
    mine.length?h('div',{}, mine.map(t=>h('div',{class:'file'}, h('span',{class:'small'},h('b',{},t.name),'  '+stamp(t.createdAt)+(t.from?`  (from ${t.from.company})`:'')),
      h('span',{class:'row',style:'margin:0'}, h('button',{class:'sm pri',onclick:()=>use(t)},'Use for this job'), t.pdf?h('button',{class:'sm',onclick:()=>openFile(t.pdf)},'Open'):null, h('button',{class:'sm danger',onclick:async()=>{ if(!confirm(`Delete the template "${t.name}"?`)) return; const j=await api('/api/ws/template-delete',{id:t.id}); if(j.ok){ toast('Template deleted'); await loadWs(true); } }},'Delete'))))):h('div',{class:'small muted'},'No saved templates yet.'));
}
function versionsList(prefix){
  const v = (ws.data.versions||[]).filter(x=>x.name.startsWith(prefix)); if(!v.length) return null;
  return h('details',{style:'margin-top:8px'}, h('summary',{class:'small muted'},`Earlier versions (${v.length})`), v.map(x=>h('div',{class:'file'}, h('span',{class:'small'},x.name+'  '+stamp(x.mtime)), h('button',{class:'sm',onclick:()=>openFile(x.rel)},'Open'))));
}
function tabCv(){
  const d=ws.data, f=d.files.cv;
  return [h('div',{class:'left'},
    h('h4',{},'Tailored CV'), f?h('div',{class:'small muted'},'Created '+stamp(d.cvAt)):h('div',{class:'small muted'},'No CV yet. Create the application first (Create with AI), or regenerate below.'),
    h('div',{class:'row'}, f?h('button',{onclick:()=>openFile(f)},'Open in PDF viewer'):null, h('button',{onclick:()=>openFile(d.folder)},'Open folder')),
    regenBox('cv','CV'), templateBox('cv','CV'), versionsList('cv-'),
    h('div',{class:'small muted',style:'margin-top:10px'},'Every claim must trace to your cv.md. If you want to change a fact, edit cv.md and regenerate; the AI will not invent new ones.')),
    h('div',{class:'right'}, frame(f,d.cvAt) || h('div',{class:'nopreview'},'No CV to preview yet.'))];
}
function tabLetter(){
  const d=ws.data, dr=ws.draft, pdf=d.files.cover; const L = dr&&dr.letter, A = dr&&dr.answers;
  let left;
  if(!dr){
    left = h('div',{class:'left'}, h('h4',{},'Motivation letter'), h('div',{class:'small muted'},'No draft yet. The AI proposes the answers (why this company, the problem you would solve, your day-one approach, tone) and writes the full draft. You edit it here and approve it before any PDF is made.'), regenBox('letter','letter draft'), templateBox('letter','motivation letter'));
  } else {
    L.achievements = L.achievements||[]; A.tone = A.tone||'Direct';
    const tone = h('select',{onchange:e=>{A.tone=e.target.value;dirty();}}, ['Direct','Formal','Conversational','Mirror the JD'].map(t=>h('option',{value:t,selected:t===A.tone},t)));
    const ach = h('div',{}, L.achievements.map((a,i)=>h('div',{class:'box'}, h('input',{placeholder:'Lead (a short phrase)',value:a.lead||'',oninput:e=>{a.lead=e.target.value;dirty();}}), area('Impact (from your CV only)',a,'impact',2), h('button',{class:'sm danger',onclick:()=>{L.achievements.splice(i,1);dirty();paintWs();}},'Remove'))),
      L.achievements.length<5?h('button',{class:'sm',onclick:()=>{L.achievements.push({lead:'',impact:''});dirty();paintWs();}},'Add achievement'):null);
    left = h('div',{class:'left'}, h('h4',{},'Motivation letter draft'),
      dr.notes?h('div',{class:'box small'},'AI notes: '+dr.notes):null,
      ws.error?h('div',{class:'errbox'},ws.error):null,
      h('div',{class:'small muted'},'These four answers are recorded as YOUR answers when you approve. Edit them so they are true for you.'),
      area('A. Why this role / company?',A,'why',3), area('B. What problem would you solve for them?',A,'problem',3), area('C. Your day-one approach (be specific)',A,'approach',3), h('div',{class:'small muted'},'D. Tone'), tone,
      h('h4',{},'The letter'), h('div',{class:'small muted'},'Greeting (optional)'), h('input',{value:L.greeting||'',oninput:e=>{L.greeting=e.target.value;dirty();}}),
      area('Opening',L,'opening',4), area('Profile intro',L,'profile_intro',3), h('div',{class:'small muted'},'Achievements'), ach, area('Problems section',L,'problems_section',4), area('Closing',L,'closing',3), area('Language sentence (optional)',L,'language_closing',2),
      h('div',{class:'row',style:'margin-top:12px'},
        h('button',{onclick:async()=>{const j=await api('/api/ws/letter-save',{num:ws.num,draft:dr});if(j.ok){ws.dirty=false;toast('Draft saved');}}},'Save draft'),
        h('button',{class:'pri',disabled:ws.busy==='letter',onclick:async()=>{ if(!confirm('Approve this letter and create the PDF? The four answers become your answers of record.')) return; ws.busy='letter'; ws.error=''; paintWs(); const j=await api('/api/ws/letter-approve',{num:ws.num,draft:dr}); ws.busy=''; if(j.ok){toast('Letter PDF created');ws.dirty=false;await refreshState();} else ws.error=j.error||'Failed'; await loadWs(true); }}, ws.busy==='letter'?'Creating...':'Approve and create PDF')),
      regenBox('letter','letter draft'), templateBox('letter','motivation letter'), versionsList('cover-letter'));
  }
  const right = h('div',{class:'right'}, pdf?[h('div',{class:'small muted',style:'padding:6px 12px'},'Approved letter PDF, created '+stamp(d.letterPdfAt)+(dr&&d.letterDraftAt>d.letterPdfAt?'  (the draft has changed since: approve again to update)':'')),frame(pdf,d.letterPdfAt)]:h('div',{class:'nopreview'},dr?'The PDF is created when you approve the draft. Nothing is sent anywhere.':'No letter yet.'));
  return [left,right];
}
function tabPortfolio(){
  const d=ws.data, pf=ws.pf, f=d.files.portfolio; const imgs = d.assets.filter(a=>a.image); const on = pf.items.filter(i=>i.on).length;
  const move=(i,dir)=>{ const j=i+dir; if(j<0||j>=pf.items.length) return; [pf.items[i],pf.items[j]]=[pf.items[j],pf.items[i]]; dirty(); paintWs(); };
  const lib = (id)=>d.library.find(x=>x.id===id);
  const cards = pf.items.map((it,i)=>{ const l=lib(it.id); const why=h('textarea',{rows:2,maxlength:300,placeholder:'One sentence: why this project matters for this job',oninput:e=>{it.why=e.target.value;dirty();}}); why.value=it.why;
    return h('div',{class:'pj'+(it.on?'':' off')}, h('div',{class:'pt'}, h('input',{type:'checkbox',checked:it.on,onchange:e=>{it.on=e.target.checked; if(it.on&&!it.images.length) it.images=l.images.slice(0,12).map(i=>i.rel); dirty();paintWs();}}), h('b',{style:'flex:1'},l.title), l.internal?h('span',{class:'pill mut'},'internal'):null, h('button',{class:'sm',onclick:()=>move(i,-1)},'\u2191'), h('button',{class:'sm',onclick:()=>move(i,1)},'\u2193')),
      it.on?[h('div',{class:'small muted',style:'margin:4px 0'},l.summary), why,
        (()=>{ const own=l.images.map(i=>({rel:i.rel,href:i.href,name:(l.captions&&l.captions[i.rel])||i.rel.split('/').pop()})); const extra=ws.showShared?imgs.filter(a=>!own.some(o=>o.rel===a.rel)).map(a=>({rel:a.rel,href:a.href,name:a.name})):[]; const pool=[...own,...extra]; return pool.length||imgs.length?[h('div',{class:'small muted'},own.length?`This project's images: click to include or remove (${it.images.length} selected, up to 12 are used).`:'This project has no images of its own yet.', imgs.length?h('button',{class:'sm',style:'margin-left:8px',onclick:()=>{ws.showShared=!ws.showShared;paintWs();}},ws.showShared?'Hide images from my added folders':`Show ${imgs.length} images from my added folders`):null), h('div',{class:'thumbs'}, pool.map(a=>h('img',{src:a.href,title:a.name,class:it.images.includes(a.rel)?'on':'',onclick:()=>{const k=it.images.indexOf(a.rel);k>=0?it.images.splice(k,1):it.images.push(a.rel);dirty();paintWs();}})))]:null; })()]:null); });
  const links = h('textarea',{rows:3,placeholder:'One per line:  label | https://...  (GitHub, Behance, YouTube, website...)',oninput:e=>{pf.links=e.target.value;dirty();}}); links.value=pf.links;
  const payload = () => ({headline:pf.headline, projects:pf.items.filter(i=>i.on).map(i=>({id:i.id,whyRelevant:i.why,images:i.images})), links:pf.links.split('\n').map(s=>s.trim()).filter(Boolean).map(s=>{const [a,b]=s.split('|').map(x=>x.trim()); return b?{label:a,url:b}:{label:a,url:a};})});
  return [h('div',{class:'left'}, h('h4',{},'Portfolio'), f?h('div',{class:'small muted'},'Created '+stamp(d.portfolioAt)):null,
      ws.error?h('div',{class:'errbox'},ws.error):null,
      h('div',{class:'small muted'},'Headline (optional)'), h('input',{value:pf.headline,oninput:e=>{pf.headline=e.target.value;dirty();}}),
      h('h4',{},`Projects (${on} selected, 1 to 5)`), cards, h('h4',{},'Extra links page'), links,
      h('div',{class:'row',style:'margin-top:10px'}, h('button',{class:'pri',disabled:ws.busy==='pf'||on<1||on>5,onclick:async()=>{ if(pf.items.some(i=>i.on&&!i.why.trim())){toast('Add a "why it matters" sentence for each selected project',true);return;} ws.busy='pf'; ws.error=''; paintWs(); const j=await api('/api/ws/portfolio-build',{num:ws.num,payload:payload()}); ws.busy=''; if(j.ok){toast('Portfolio rebuilt');ws.dirty=false;await refreshState();} else ws.error=j.error||'Failed'; await loadWs(true); }}, ws.busy==='pf'?'Building...':'Rebuild PDF from these choices'), h('button',{onclick:()=>openFile(d.folder)},'Open folder')),
      h('div',{class:'small muted'},'Rebuilding is instant and free. Projects come only from your verified library (data/portfolio-projects.json).'),
      regenBox('portfolio','portfolio'), templateBox('portfolio','portfolio'), versionsList('portfolio-')),
    h('div',{class:'right'}, frame(f,d.portfolioAt) || h('div',{class:'nopreview'},'No portfolio to preview yet.'))];
}
function tabSources(){
  const d=ws.data, s=d.sources; const urls=h('textarea',{rows:5,placeholder:'One link per line: a GitHub repo, case study, demo video, portfolio project...'}); urls.value=(s.urls||[]).join('\n'); const notes=h('textarea',{rows:4,placeholder:'Anything the AI should know or emphasise for this application'}); notes.value=s.notes||''; const folder=h('input',{placeholder:'Folder path, e.g. D:\\Portfolio\\CaseStudy'});
  const res = h('div',{class:'small muted'});
  return [h('div',{class:'left'}, h('h4',{},'Extra sources for this application'), h('div',{class:'small muted'},'Everything here is used by the AI for the CV, letter and portfolio of this job. It is treated as your own material. Web pages it reads are untrusted data.'),
      h('h4',{},'Links'), urls, h('h4',{},'Notes / instructions'), notes,
      h('div',{class:'row',style:'margin-top:8px'}, h('button',{class:'pri',onclick:async()=>{const j=await api('/api/ws/sources',{num:ws.num,urls:urls.value.split('\n'),notes:notes.value});if(j.ok){toast('Sources saved');await loadWs(true);}}},'Save links and notes')),
      h('h4',{},'Add a folder'), h('div',{class:'small muted'},'Images, PDFs and text files (up to 80, 2 levels deep) are copied into this application so the AI and the portfolio can use them. Your originals are not changed.'),
      h('div',{class:'row'}, folder, DATA.remote?null:h('button',{onclick:async()=>{ const j=await api('/api/pick-folder',{start:folder.value.trim()}); if(j.ok&&j.path){ folder.value=j.path; toast('Folder chosen. Press "Add folder" to copy its images and files in.'); } }},'Browse...'), h('button',{onclick:async()=>{ if(!folder.value.trim()) return; const j=await api('/api/ws/add-folder',{num:ws.num,path:folder.value.trim()}); if(j.ok){ res.textContent=`Found ${j.found}, copied ${j.copied}${j.skipped?`, skipped ${j.skipped} too large`:''}${j.truncated?' (limited to 80)':''}.`; folder.value=''; await loadWs(true); } }},'Add folder')), res,
      (s.folders||[]).length?h('div',{class:'small muted'},'Folders added: '+s.folders.join(' ; ')):null),
    h('div',{class:'right',style:'overflow:auto;padding:14px 18px'}, h('h4',{style:'margin-top:0'},`Files available to this application (${d.assets.length})`),
      d.assets.length?h('div',{class:'thumbs'}, d.assets.filter(a=>a.image).map(a=>h('img',{src:a.href,title:a.name,class:'on',style:'width:96px;height:96px;opacity:1;cursor:default'}))):h('div',{class:'muted small'},'Nothing yet.'),
      h('div',{class:'small muted'}, d.assets.filter(a=>!a.image).map(a=>a.name).join(', ')))];
}
function paintWs(){
  if(!ws.open) return; const root = $('#ws'); const d = ws.data;
  const tabs=[['cv','CV'],['letter','Motivation letter'],['portfolio','Portfolio'],['sources','Sources']];
  const head = h('div',{class:'wh'}, h('h2',{}, d?`${d.company} \u2014 ${d.role}`:'Loading...'), h('div',{class:'tabs',style:'margin:0'}, tabs.map(([id,l])=>h('div',{class:'tab'+(ws.tab===id?' on':''),onclick:()=>{ws.tab=id;ws.error='';paintWs();}},l))), h('div',{style:'flex:1'}), ws.dirty?h('span',{class:'pill warn'},'unsaved edits'):null, h('button',{onclick:closeWorkspace},'Close'));
  if(!d){ root.replaceChildren(head, h('div',{class:'wb one'}, h('div',{class:'nopreview'},'Loading...'))); return; }
  const keep = root.querySelector('.left')?.scrollTop || 0;
  const body = h('div',{class:'wb'}, ...(ws.tab==='cv'?tabCv():ws.tab==='letter'?tabLetter():ws.tab==='portfolio'?tabPortfolio():tabSources()));
  root.replaceChildren(head, body); const l = root.querySelector('.left'); if(l) l.scrollTop = keep;
}

