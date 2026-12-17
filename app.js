const DEF=[["filled","Form filling"],["hod","HOD sign"],["cost","Costing"],["appr","Approval"],["ot","OT submission"]];
let STEPS=DEF,forms=[],confirmId=null,view="home",open=null,editId=null,calcId=null,editItem=null;
const VIEWS={home:"Add forms",patients:"Patients",bulk:"Bulk update",track:"Form tracking",done:"Completed forms",rename:"Edit steps",account:"Account"};
const $=id=>document.getElementById(id);
const el=(t,text,c)=>{const e=document.createElement(t);if(text!=null)e.textContent=text;if(c)e.className=c;return e};
const today=()=>new Date().toLocaleDateString("en-IN",{day:"numeric",month:"short",year:"numeric"});
const next=r=>STEPS[STEPS.reduce((l,s,i)=>r.done[s[0]]?i:l,-1)+1];
const cfg=()=>forms.find(x=>x.id==="settings")||{};
const nm=r=>r.patient||r.item||"";
const n_=r=>r.forms||1;
const total=a=>a.reduce((t,r)=>t+n_(r),0);
const rs=n=>"₹"+(+n||0).toLocaleString("en-IN",{maximumFractionDigits:2});
const pctOf=r=>r.pct==null?100:r.pct;
const usable=r=>Math.round((r.budget||0)*pctOf(r))/100;
const spent=r=>(r.expenses||[]).reduce((t,x)=>t+x.amt,0);
const pts=a=>{const n=new Set(a.map(r=>(r.reg||nm(r)).toLowerCase())).size;return n+(n===1?" patient":" patients")};
/* Records are kept encrypted (AES-GCM) in localStorage; KEY comes from the login (auth.js). */
let KEY=null,cache=[];
const local=()=>cache;
const dec=new TextDecoder();
async function readAll(){
  const t=localStorage.getItem("lp");if(!t)return [];
  let o;try{o=JSON.parse(t)}catch(e){throw new Error("corrupt")}
  if(Array.isArray(o))return o; /* older, unencrypted data: re-saved encrypted by migrate() */
  if(!o||!o.iv||!o.d)throw new Error("corrupt");
  const a=JSON.parse(dec.decode(await crypto.subtle.decrypt({name:"AES-GCM",iv:LPAuth.unb64(o.iv)},KEY,LPAuth.unb64(o.d))));
  return Array.isArray(a)?a:[];
}
async function writeAll(a){
  const iv=LPAuth.rnd(12),d=await crypto.subtle.encrypt({name:"AES-GCM",iv},KEY,new TextEncoder().encode(JSON.stringify(a)));
  localStorage.setItem("lp",JSON.stringify({v:2,iv:LPAuth.b64(iv),d:LPAuth.b64(d)}));
}
let queue=Promise.resolve();
const save=(r,remove)=>queue=queue.then(()=>doSave(r,remove),()=>doSave(r,remove));
async function doSave(r,remove){
  $("msg").textContent="";
  try{
    const a=(await readAll()).filter(x=>x.id!==r.id);if(!remove)a.push(r);await writeAll(a);forms=cache=a;draw();
    return true;
  }catch(e){$("msg").textContent="That change wasn’t saved. Please try again.";return false}
}
function editForm(r){
  const f=el("form"),L=(t,k,v,o={})=>{const l=el("label",t,o.w===false?"":"wide"),i=el("input");i.name=k;i.value=v;i.required=o.req!==false;if(o.type){i.type=o.type;if(o.type==="number")i.step=o.step||"any"}if(o.min!=null)i.min=o.min;i.maxLength=o.max||100;l.append(i);f.append(l)};
  L("Patient name","patient",nm(r));
  L("Age","age",r.age||"",{w:false,max:20});
  const sl=el("label","Sex"),ss=el("select");ss.name="sex";["Male","Female","Other"].forEach(x=>ss.add(new Option(x,x)));ss.value=r.sex||"Male";sl.append(ss);f.append(sl);
  L("Registration number","reg",r.reg||"",{max:40});
  L("Surgery","surgery",r.surgery||"",{max:80,req:false});
  const ul=el("label","Unit","wide"),us=el("select");us.name="unit";[1,2].forEach(x=>us.add(new Option("Unit "+x,x)));us.value=r.unit||1;ul.append(us);f.append(ul);
  L("Number of forms","forms",n_(r),{w:false,type:"number",min:1,step:1});
  L("Number of quotations","quotes",r.quotes||0,{w:false,type:"number",min:0,step:1});
  L("Budget (₹)","budget",r.budget||"",{w:false,type:"number",min:0,req:false});
  L("Can use (%)","pct",pctOf(r),{w:false,type:"number",min:0,req:false});
  const sv=el("button","Save changes","go wide"),cx=el("button","Cancel","wide");cx.type="button";cx.onclick=()=>{editId=null;draw()};
  f.append(sv,cx);
  f.onsubmit=async e=>{e.preventDefault();const g=k=>f.elements[k].value.trim();
    if(!g("patient")||!g("reg")||!g("age")){$("msg").textContent="Name, age and registration number can’t be blank.";return}
    if(await save({...r,patient:g("patient"),age:g("age"),sex:g("sex"),reg:g("reg"),surgery:g("surgery"),unit:+g("unit"),forms:+g("forms"),quotes:+g("quotes"),budget:+g("budget")||0,pct:g("pct")===""?100:Math.min(100,Math.max(0,+g("pct")))})){editId=null;open=(g("reg")||g("patient")).toLowerCase();draw();$("msg").textContent="Changes saved."}};
  return f;
}
/* Photos are kept on this device in IndexedDB: localStorage is too small for images. */
let photoId=null;
const idb=new Promise((ok,no)=>{const q=indexedDB.open("lp-photos",1);q.onupgradeneeded=()=>q.result.createObjectStore("p");q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error)});
idb.catch(()=>{});
async function store(mode,fn){const db=await idb;return new Promise((ok,no)=>{const t=db.transaction("p",mode),q=fn(t.objectStore("p"));t.oncomplete=()=>ok(q.result);t.onerror=t.onabort=()=>no(t.error)})}
async function sealBlob(b){const iv=LPAuth.rnd(12);return {iv,d:await crypto.subtle.encrypt({name:"AES-GCM",iv},KEY,await b.arrayBuffer())}}
async function openBlob(v){if(!v)return null;if(v instanceof Blob)return v;return new Blob([await crypto.subtle.decrypt({name:"AES-GCM",iv:v.iv},KEY,v.d)],{type:"image/jpeg"})}
async function shrink(file){
  const u=URL.createObjectURL(file),im=new Image();
  try{im.src=u;await im.decode();
    const k=Math.min(1,2000/Math.max(im.width,im.height)),c=document.createElement("canvas");c.width=Math.round(im.width*k);c.height=Math.round(im.height*k);
    c.getContext("2d").drawImage(im,0,0,c.width,c.height);
    return await new Promise((ok,no)=>c.toBlob(b=>b?ok(b):no(),"image/jpeg",.82));
  }finally{URL.revokeObjectURL(u)}
}
const rec=id=>local().find(x=>x.id===id);
async function addPhotos(id,files){
  $("msg").textContent="Saving photos…";let n=0;
  for(const file of files){
    try{const key="p"+Date.now()+Math.random().toString(36).slice(2,7),blob=await shrink(file);
      const sealed=await sealBlob(blob);await store("readwrite",o=>o.put(sealed,key));
      const r=rec(id);if(!r||!await save({...r,photos:[...(r.photos||[]),key]})){store("readwrite",o=>o.delete(key)).catch(()=>{});break}n++;
    }catch(e){break}
  }
  $("msg").textContent=n===files.length?"Saved "+n+(n===1?" photo.":" photos."):"Saved "+n+" of "+files.length+" photos. Check free space and try the rest again.";
}
async function removePhoto(id,key){
  const r=rec(id);if(!r||!await save({...r,photos:(r.photos||[]).filter(k=>k!==key)}))return false;
  store("readwrite",o=>o.delete(key)).catch(()=>{});$("msg").textContent="Photo deleted.";return true;
}
function confirmBtn(text,fn){const b=el("button",text);b.type="button";b.onclick=()=>{if(!b.dataset.sure){b.dataset.sure=1;b.textContent="Tap again to delete";return}fn()};return b}
function viewer(r,key,blob,num){
  const url=URL.createObjectURL(blob),close=()=>{v.remove();URL.revokeObjectURL(url)};
  const v=el("div",null,"view"),im=el("img"),dl=el("a","Download","pickfile go"),del=confirmBtn("Delete photo",async()=>{if(await removePhoto(r.id,key))close()}),cx=el("button","Close");
  im.src=url;im.alt="Photo "+num;dl.href=url;dl.download=(nm(r)+"-"+(r.reg||"")+"-"+num+".jpg").replace(/[^\w.-]+/g,"_");
  cx.onclick=close;
  v.append(im,dl,del,cx);document.body.append(v);
}
let urls=[];
function photos(r,box){
  const back=el("button","← Back","line");back.onclick=()=>{photoId=null;$("msg").textContent="";draw();scrollTo(0,0)};
  const have=r.photos||[];
  box.append(back,el("h2",nm(r)),el("p",have.length+" photos saved, "+n_(r)+" forms"));
  const pick=(text,cam,c)=>{const l=el("label",text,c),i=el("input");i.type="file";i.accept="image/*";if(cam)i.capture="environment";else i.multiple=true;i.onchange=()=>{const a=[...i.files];i.value="";if(a.length)addPhotos(r.id,a)};l.append(i);box.append(l)};
  pick("Take photo",true,"pickfile go");pick("Choose from gallery",false,"pickfile");
  const g=el("div",null,"grid");box.append(g);
  have.forEach((key,n)=>{const c=el("div"),b=el("button",null,"thumb"),im=el("img");im.alt="Photo "+(n+1);b.append(im);c.append(b,confirmBtn("Delete",()=>removePhoto(r.id,key)));g.append(c);
    const mine=urls;
    store("readonly",o=>o.get(key)).then(openBlob).then(blob=>{if(!blob){b.textContent="Photo missing";return}if(mine!==urls)return;const u=URL.createObjectURL(blob);urls.push(u);im.src=u;b.onclick=()=>viewer(r,key,blob,n+1)}).catch(()=>{b.textContent="Couldn’t open photo"})});
}
function card(r){
  if(editId===r.id){const a=el("article");a.append(el("h2","Edit "+nm(r)),editForm(r));return a}
  const a=el("article"),ol=el("ol"),n=next(r),row=el("div",null,"row");
  const info=[r.age&&"Age "+r.age,r.sex,r.reg&&"Reg. no. "+r.reg,r.surgery&&"Surgery: "+r.surgery,r.unit?"Unit "+r.unit:"Unit not set"].filter(Boolean).join(", ");
  a.append(el("h2",nm(r)),el("p",info),el("p","Forms: "+n_(r)+", quotations: "+(r.quotes||0)));
  if(r.budget)a.append(el("p","Budget "+rs(r.budget)+" · usable "+pctOf(r)+"% = "+rs(usable(r))+(r.expenses?.length?" · left "+rs(usable(r)-spent(r)):""),"bud"));
  STEPS.forEach(([k,name])=>{const now=n&&n[0]===k,li=el("li",null,r.done[k]?"done":now?"now":"");li.append(el("span",name),el("span",r.done[k]||(now?"Pending":"")));ol.append(li)});
  const btn=(t,fn,c)=>{const b=el("button",t,c);b.onclick=fn;row.append(b)};
  if(n)btn("Mark "+n[1]+" done",async()=>{if(await save({...r,done:{...r.done,[n[0]]:today()}})&&n[0]==="ot")$("msg").textContent="Done. Moved to Completed forms."},"go");
  const last=STEPS.filter(s=>r.done[s[0]]).pop();
  if(last&&last[0]!=="filled")btn("Undo",()=>{const d={...r.done};delete d[last[0]];save({...r,done:d})});
  btn("Photos ("+(r.photos?.length||0)+")",()=>{photoId=r.id;confirmId=null;$("msg").textContent="";draw();scrollTo(0,0)});
  btn("Edit",()=>{editId=r.id;confirmId=null;draw()});
  btn("Calculator",()=>{calcId=r.id;confirmId=null;draw();scrollTo(0,0)});
  btn(confirmId===r.id?"Confirm delete":"Delete",()=>{if(confirmId===r.id)save(r,true).then(ok=>ok&&(r.photos||[]).forEach(k=>store("readwrite",o=>o.delete(k)).catch(()=>{})));else{confirmId=r.id;draw()}});
  a.append(ol);a.append(row);return a;
}
function line(left,right,fn){const b=el("button",null,"line");b.append(el("span",left),el("span",right));b.onclick=fn;return b}
function names(recs,box,empty){
  const g=new Map();
  recs.forEach(r=>{const k=(r.reg||nm(r)).toLowerCase();g.set(k,[...(g.get(k)||[]),r])});
  if(!g.size)box.append(el("p",empty));
  [...g].sort((a,b)=>nm(a[1][0]).localeCompare(nm(b[1][0]))).forEach(([k,a])=>{
    box.append(line(nm(a[0])+(a[0].reg?" ("+a[0].reg+")":""),total(a)+" forms",()=>{open=open===k?null:k;draw()}));
    if(open===k)a.forEach(r=>box.append(card(r)));
  });
}
let picked=new Set(),bf="",bt="",sure=false,busy=false,undo=null;
const note=t=>$("msg").textContent=t;
function bulk(act,box){
  const drop=(t,opts,val,fn)=>{const l=el("label",t),s=el("select");opts.forEach(([k,n])=>s.add(new Option(n,k)));s.value=val;s.onchange=()=>{fn(s.value);sure=false;draw()};l.append(s);box.append(l)};
  const btn=(t,fn,c)=>{const b=el("button",t,c||"line");b.onclick=fn;box.append(b);return b};
  const at=STEPS.slice(1),idx=k=>STEPS.findIndex(s=>s[0]===k);
  if(bf&&!at.some(s=>s[0]===bf))bf="";if(bt&&!at.some(s=>s[0]===bt))bt="";
  if(undo&&!busy)btn("Undo last bulk update",async()=>{for(const r of undo)if(!await save(r))return;undo=null;draw();note("Bulk update undone.")});
  drop("Show patients waiting at",[["","All steps"],...at],bf,v=>{bf=bt=v;picked.clear()});
  const shown=act.filter(r=>!bf||next(r)[0]===bf),sel=shown.filter(r=>picked.has(r.id));
  if(!shown.length){box.append(el("p","No patients to update."));return}
  const all=sel.length===shown.length;
  btn(all?"Clear all":"Select all ("+shown.length+")",()=>{shown.forEach(r=>all?picked.delete(r.id):picked.add(r.id));sure=false;draw()});
  shown.forEach(r=>{const l=el("label",null,"pick"),c=el("input"),t=el("span");c.type="checkbox";c.checked=picked.has(r.id);
    c.onchange=()=>{c.checked?picked.add(r.id):picked.delete(r.id);sure=false;draw()};
    t.append(el("b",nm(r)+(r.reg?" ("+r.reg+")":"")),el("br"),el("span",n_(r)+" forms, waiting for "+next(r)[1]));l.append(c,t);box.append(l)});
  drop("Mark this step done",[["","Choose step"],...at],bt,v=>bt=v);
  const i=idx(bt),todo=sel.filter(r=>i>=idx(next(r)[0]));
  const b=btn(!sel.length?"Select patients first":!bt?"Choose a step":!todo.length?"Already done for these":(sure?"Tap again to confirm: ":"Mark done: ")+todo.length+" patients, "+total(todo)+" forms",async()=>{
    if(!sure){sure=true;draw();return}
    busy=true;sure=false;const before=[];
    for(const r of todo){const done={...r.done};STEPS.slice(idx(next(r)[0]),i+1).forEach(([k])=>done[k]=today());if(!await save({...r,done}))break;before.push(r)}
    busy=false;undo=before.length?before:null;picked.clear();draw();
    if(before.length===todo.length)note("Updated "+before.length+" patients.");
  },"go line");
  b.disabled=busy||!todo.length;
}
function draw(){
  const s=forms.find(x=>x.id==="settings");
  const list=DEF.slice();
  (s?.extra||[]).forEach(x=>{const i=list.findIndex(d=>d[0]===x.before);list.splice(i<0?list.length-1:i,0,[x.k,x.name])});
  STEPS=list.map(([k,d])=>[k,s?.names?.[k]||d]);
  const sig=STEPS.map(x=>x[0]).join();
  const recs=forms.filter(x=>x.id!=="settings").sort((a,b)=>b.at-a.at),act=recs.filter(next),fin=recs.filter(r=>!next(r)),box=$("list");
  $("title").textContent=VIEWS[view];$("home").hidden=view!=="home";$("tools").hidden=view!=="patients";
  $("sum").textContent=view==="done"?total(fin)+" forms completed":view==="rename"||view==="home"||view==="account"?"":view==="track"?pts(act)+" pending":total(act)+" forms pending";
  urls.forEach(URL.revokeObjectURL);urls=[];
  const pr=photoId&&recs.find(x=>x.id===photoId);
  if(pr){$("title").textContent="Form photos";$("home").hidden=$("tools").hidden=true;$("sum").textContent="";box.textContent="";photos(pr,box);return}
  photoId=null;
  if(calcId&&!recs.find(x=>x.id===calcId))calcId=null;
  if(calcId){$("title").textContent="Smart calculator";$("home").hidden=$("tools").hidden=true;$("sum").textContent="";box.textContent="";calc(recs.find(x=>x.id===calcId),box);return}
  if(view==="rename"&&box.querySelector("#ren")?.dataset.sig===sig)return;
  box.textContent="";
  if(view==="patients"){
    const f=$("f"),v=f.value;f.textContent="";f.add(new Option("All steps",""));
    STEPS.slice(1).forEach(x=>f.add(new Option("Waiting: "+x[1],x[0])));f.value=v;
    const q=$("q").value.toLowerCase(),shown=act.filter(r=>(nm(r)+" "+(r.reg||"")+" "+(r.surgery||"")).toLowerCase().includes(q)&&(!v||next(r)[0]===v));
    if(!shown.length&&act.length)box.append(el("p","No patients match."));
    else names(shown,box,"No patients with pending forms.");
  }
  else if(view==="bulk")bulk(act,box);
  else if(view==="done")names(fin,box,"No completed forms yet.");
  else if(view==="track")STEPS.slice(1).forEach(([k,name])=>box.append(line(name,pts(act.filter(r=>next(r)[0]===k)),()=>{go("patients","#step="+k)})));
  else if(view==="account")account(box);
  else if(view==="rename"){
    const fm=el("form");fm.id="ren";fm.dataset.sig=sig;
    STEPS.forEach(([k,name],n)=>{const l=el("label","Step "+(n+1),"wide"),i=el("input");i.name=k;i.value=name;i.maxLength=40;l.append(i);fm.append(l);
      if(k[0]==="x"){const d=el("button","Remove step "+(n+1),"wide");d.type="button";d.onclick=async()=>{if(!d.dataset.sure){d.dataset.sure=1;d.textContent="Tap again to remove";return}const c=cfg();if(await save({...c,extra:c.extra.filter(x=>x.k!==k)}))$("msg").textContent="Step removed."};fm.append(d)}});
    fm.append(el("button","Save step names","go wide"));
    fm.onsubmit=async e=>{e.preventDefault();const names={};fm.querySelectorAll("input").forEach(i=>names[i.name]=i.value.trim());if(await save({...cfg(),id:"settings",names}))$("msg").textContent="Step names saved."};
    const add=el("form"),l1=el("label","New step name","wide"),i=el("input"),l2=el("label","Add it before","wide"),sel=el("select");
    i.required=true;i.maxLength=40;l1.append(i);STEPS.slice(1).forEach(([k,n])=>sel.add(new Option(n,k)));sel.value="ot";l2.append(sel);
    add.append(l1,l2,el("button","Add step","go wide"));
    add.onsubmit=async e=>{e.preventDefault();const name=i.value.trim(),c=cfg();if(name&&await save({...c,id:"settings",extra:[...(c.extra||[]),{k:"x"+Date.now(),name,before:sel.value}]}))$("msg").textContent="Step added."};
    box.append(el("h3","Add a step"),add,el("h3","Rename steps"),fm);
  }
}
function account(box){
  const f=el("form"),mk=(t,n)=>{const l=el("label",t,"wide"),i=el("input");i.type="password";i.name=n;i.required=true;i.autocomplete=n==="cur"?"current-password":"new-password";l.append(i);f.append(l)};
  mk("Current password","cur");mk("New password (at least 8 characters)","nw");mk("Confirm new password","cf");
  f.append(el("button","Change password","go wide"));
  f.onsubmit=async e=>{e.preventDefault();const g=k=>f.elements[k].value;
    if(g("nw").length<8)return note("The new password needs at least 8 characters.");
    if(g("nw")!==g("cf"))return note("The new passwords don’t match.");
    if(LPAuth.wait()>0)return note("Too many wrong attempts. Wait a moment.");
    const ok=await LPAuth.change(g("cur"),g("nw"));if(!ok)LPAuth.fail();
    note(ok?"Password changed.":"Current password is wrong.");if(ok)f.reset()};
  const lock=el("a","Lock now","pickfile go");lock.href="login.html?lock=1";
  box.append(el("h3","Change password"),f,el("h3","Lock"),el("p","The app also locks itself after 10 minutes without use, and when the tab is closed."),lock);
}
function calc(r,box){
  const back=el("button","← Back","line");back.type="button";back.onclick=()=>{calcId=editItem=null;draw();scrollTo(0,0)};box.append(back);
  const info=[r.age&&"Age "+r.age,r.sex,r.reg&&"Reg. no. "+r.reg,r.surgery&&"Surgery: "+r.surgery,r.unit&&"Unit "+r.unit].filter(Boolean).join(", "),n=next(r),d=el("article");
  d.append(el("h2",nm(r)),el("p",info),el("p","Forms: "+n_(r)+", quotations: "+(r.quotes||0)+(n?", waiting for "+n[1]:", all steps done")));
  box.append(d);
  const bfm=el("form"),mk=(t,v,max)=>{const l=el("label",t),i=el("input");i.type="number";i.step="any";i.min=0;if(max)i.max=max;i.inputMode="decimal";i.value=v;l.append(i);bfm.append(l);return i};
  const bi=mk("Budget (₹)",r.budget||""),pi=mk("Can use (%)",pctOf(r),100);
  bfm.append(el("button","Save budget","go wide"));
  bfm.onsubmit=async e=>{e.preventDefault();if(await save({...r,budget:+bi.value||0,pct:pi.value===""?100:Math.min(100,Math.max(0,+pi.value))}))note("Budget saved.")};
  box.append(bfm);
  const u=usable(r),s=spent(r),left=u-s,ex=r.expenses||[],sm=el("div",null,"sum4");
  [["Actual budget",rs(r.budget)],["Usable ("+pctOf(r)+"%)",rs(u)],["Spent",rs(s)],[left<0?"Over by":"Remaining",rs(Math.abs(left))]].forEach(([t,v],i)=>{const c=el("div",null,"stat"+(i===3&&left<0?" over":""));c.append(el("span",t),el("b",v));sm.append(c)});
  box.append(sm);
  const bar=el("div",null,"bar"),fill=el("i");fill.style.width=Math.min(100,u?s/u*100:0)+"%";bar.append(fill);box.append(bar);
  if(!u)box.append(el("p","Enter the budget and the percentage you can use, then tap Save budget."));
  const af=el("form"),ll=el("label","Label"),li=el("input"),al=el("label","Amount (₹)"),ai=el("input");
  li.placeholder="Type any label";li.required=true;li.maxLength=40;ll.append(li);
  ai.type="number";ai.step="any";ai.min=0;ai.required=true;ai.inputMode="decimal";al.append(ai);
  const chips=el("div",null,"wide chips"),used=new Set(ex.map(x=>x.label.toLowerCase()));
  for(const t of ["Surgical","Medicine","Oxygenator","Tubings","Valve","Octopus","IABP"]){const c=el("button",(used.has(t.toLowerCase())?"✓ ":"")+t,"chip");c.type="button";c.onclick=()=>{li.value=t;ai.focus()};chips.append(c)}
  af.append(chips,ll,al,el("button","Add amount","go wide"));
  af.onsubmit=e=>{e.preventDefault();const amt=+ai.value,lb=li.value.trim();if(!(amt>=0)||!lb)return;save({...r,expenses:[...ex,{id:"e"+Date.now(),label:lb,amt}]})};
  box.append(el("h3","Add an amount"),af);
  box.append(el("h3","Where the budget went"));
  if(!ex.length)box.append(el("p","No amounts added yet."));
  let run=u;
  ex.forEach(x=>{
    run-=x.amt;
    if(editItem===x.id){
      const fm=el("form",null,"editrow"),l1=el("label","Label"),i1=el("input"),l2=el("label","Amount (₹)"),i2=el("input"),sv=el("button","Save","go"),cx=el("button","Cancel");
      i1.value=x.label;i1.required=true;i1.maxLength=40;l1.append(i1);
      i2.type="number";i2.step="any";i2.min=0;i2.required=true;i2.inputMode="decimal";i2.value=x.amt;l2.append(i2);
      cx.type="button";cx.onclick=()=>{editItem=null;draw()};
      fm.onsubmit=e=>{e.preventDefault();const amt=+i2.value,lb=i1.value.trim();if(!(amt>=0)||!lb)return;editItem=null;save({...r,expenses:ex.map(y=>y.id===x.id?{...y,label:lb,amt}:y)})};
      fm.append(l1,l2,sv,cx);box.append(fm);return;
    }
    const row=el("div",null,"exp"),t=el("div"),l=el("span",run<0?"Over by "+rs(-run):"Left "+rs(run));
    t.append(el("b",x.label),el("span",rs(x.amt)+(u?" · "+Math.round(x.amt/u*1000)/10+"% of usable":"")));
    if(run<0)l.className="over";
    const del=el("button","✕");del.type="button";del.setAttribute("aria-label","Remove "+x.label);
    del.onclick=()=>{if(!del.dataset.sure){del.dataset.sure=1;del.textContent="Tap again";return}save({...r,expenses:ex.filter(y=>y.id!==x.id)})};
    const m=el("div",null,"bar"),f=el("i");f.style.width=Math.min(100,u?x.amt/u*100:0)+"%";m.append(f);
    const ed=el("button","✎");ed.type="button";ed.setAttribute("aria-label","Edit "+x.label);ed.onclick=()=>{editItem=x.id;draw()};
    row.append(t,l,ed,del,m);box.append(row);
  });
}
const PAGES={'home': 'index.html', 'patients': 'patients.html', 'bulk': 'bulk-update.html', 'track': 'tracking.html', 'done': 'completed.html', 'rename': 'steps.html', 'account': 'account.html'};
function go(v,q){location.href=PAGES[v]+(q||"")}
const ICONS={bulk:"M4 7l2 2 3-4M4 16l2 2 3-4M13 7h7M13 16h7",home:"M12 5v14M5 12h14",patients:"M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c0-4 4-6 8-6s8 2 8 6",track:"M5 20v-8M12 20V4M19 20v-11",done:"M4 12l5 5L20 6",rename:"M4 20h4L19 9l-4-4L4 16z",account:"M7 11V8a5 5 0 0110 0v3M5 11h14v10H5z"};
const PAGE=document.body.dataset.page;
if(PAGE==="menu")Object.entries(VIEWS).forEach(([k,t])=>{const l=el("a");l.href=PAGES[k];l.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+ICONS[k]+'"/></svg>';l.append(el("span",t));$("tiles").append(l)});
if(PAGE==="menu"){const l=el("a");l.href="login.html?lock=1";l.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 11V8a5 5 0 019.5-2M5 11h14v10H5z"/></svg>';l.append(el("span","Lock"));$("tiles").append(l)}
if($("add"))$("add").onsubmit=async e=>{
  e.preventDefault();const sb=e.target.querySelector(".go");sb.disabled=true;setTimeout(()=>sb.disabled=false,800);
  const r={id:"f"+Date.now(),at:Date.now(),patient:$("name").value.trim(),age:$("age").value.trim(),sex:$("sex").value,reg:$("reg").value.trim(),surgery:$("surg").value.trim(),unit:+$("unit").value,forms:+$("num").value,quotes:+$("quo").value,budget:+$("bud").value||0,pct:$("pct").value===""?100:Math.min(100,Math.max(0,+$("pct").value)),done:{filled:today()}};
  if(r.patient&&await save(r)){e.target.reset();$("msg").textContent="Saved. To see updates, open the Patients page."}
};
if($("q"))$("q").oninput=$("f").onchange=draw;
addEventListener("storage",e=>{if(e.key==="lp"&&KEY)readAll().then(a=>{forms=cache=a;if(PAGE!=="menu")draw()}).catch(()=>{})});
async function migrate(){
  try{
    const t=localStorage.getItem("lp");if(t&&Array.isArray(JSON.parse(t)))await writeAll(cache);
    const ks=await store("readonly",o=>o.getAllKeys()),vs=await store("readonly",o=>o.getAll());
    for(let i=0;i<ks.length;i++)if(vs[i] instanceof Blob){const sd=await sealBlob(vs[i]);await store("readwrite",o=>o.put(sd,ks[i]))}
  }catch(e){}
}
(async()=>{
  KEY=await LPAuth.key();
  if(!KEY)return LPAuth.kick();
  try{forms=cache=await readAll()}catch(e){
    const m=document.querySelector("main");m.textContent="";m.append(el("p","The saved data couldn’t be opened."));const a=el("a","Lock and sign in again","pickfile go");a.href="login.html?lock=1";m.append(a);document.body.classList.add("ready");return;
  }
  LPAuth.watch();migrate();
  if(PAGE!=="menu"){view=PAGE;draw();const k=new URLSearchParams(location.hash.slice(1)).get("step");if(k&&PAGE==="patients"){$("f").value=k;draw()}}
  document.body.classList.add("ready");
  navigator.storage?.persist?.();
})();
