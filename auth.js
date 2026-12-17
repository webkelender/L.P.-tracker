"use strict";
/* Login + encryption. A random 256-bit data key encrypts all records and photos (AES-GCM).
   That key is itself locked with a key derived from the password (PBKDF2, 310k rounds), so
   changing the password never needs the data to be re-encrypted. */
(()=>{
const AK="lp_auth",SK="lp_dek",TK="lp_act",FK="lp_fail",IDLE=10*60*1000,ITER=310000;
const b64=u=>{let s="";for(const c of new Uint8Array(u))s+=String.fromCharCode(c);return btoa(s)};
const unb64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const rnd=n=>crypto.getRandomValues(new Uint8Array(n));
const ss=f=>{try{return f(sessionStorage)}catch(e){return null}};
const page=()=>location.pathname.split("/").pop()||"index.html";
const PAGES=["index.html","patients.html","bulk-update.html","tracking.html","completed.html","steps.html","menu.html","account.html"];
async function wk(pw,salt,iter){
  const base=await crypto.subtle.importKey("raw",new TextEncoder().encode(pw),"PBKDF2",false,["deriveKey"]);
  return crypto.subtle.deriveKey({name:"PBKDF2",salt,iterations:iter,hash:"SHA-256"},base,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
}
async function wrap(pw,raw){
  const salt=rnd(16),iv=rnd(12),w=await crypto.subtle.encrypt({name:"AES-GCM",iv},await wk(pw,salt,ITER),raw);
  return {v:1,iter:ITER,salt:b64(salt),iv:b64(iv),w:b64(w)};
}
async function open(pw){
  try{const a=JSON.parse(localStorage.getItem(AK));
    return new Uint8Array(await crypto.subtle.decrypt({name:"AES-GCM",iv:unb64(a.iv)},await wk(pw,unb64(a.salt),a.iter),unb64(a.w)));
  }catch(e){return null}
}
const start=raw=>ss(s=>{s.setItem(SK,b64(raw));s.setItem(TK,String(Date.now()))});
const kick=()=>location.replace("login.html?next="+encodeURIComponent(page()));
const LP=window.LPAuth={
  b64,unb64,rnd,
  supported:()=>!!(window.crypto&&crypto.subtle),
  exists:()=>{try{return !!localStorage.getItem(AK)}catch(e){return false}},
  async setup(pw){const raw=rnd(32);localStorage.setItem(AK,JSON.stringify(await wrap(pw,raw)));start(raw)},
  async unlock(pw){const raw=await open(pw);if(!raw)return false;start(raw);localStorage.removeItem(FK);return true},
  async change(cur,pw){const raw=await open(cur);if(!raw)return false;localStorage.setItem(AK,JSON.stringify(await wrap(pw,raw)));return true},
  async key(){
    const t=ss(s=>s.getItem(SK));if(!t)return null;
    if(Date.now()-(+ss(s=>s.getItem(TK))||0)>IDLE){LP.lock();return null}
    ss(s=>s.setItem(TK,String(Date.now())));
    return crypto.subtle.importKey("raw",unb64(t),"AES-GCM",false,["encrypt","decrypt"]);
  },
  lock(){ss(s=>{s.removeItem(SK);s.removeItem(TK)})},
  wait(){try{const f=JSON.parse(localStorage.getItem(FK)||"{}");return Math.max(0,Math.ceil(((f.until||0)-Date.now())/1000))}catch(e){return 0}},
  fail(){try{const f=JSON.parse(localStorage.getItem(FK)||"{}"),n=(f.n||0)+1;
    localStorage.setItem(FK,JSON.stringify({n,until:n>=3?Date.now()+Math.min(300,2**(n-2))*1000:0}))}catch(e){}},
  erase(){
    ["lp",AK,FK].forEach(k=>{try{localStorage.removeItem(k)}catch(e){}});LP.lock();
    return new Promise(ok=>{try{const q=indexedDB.deleteDatabase("lp-photos");q.onsuccess=q.onerror=q.onblocked=()=>ok()}catch(e){ok()}});
  },
  watch(){
    let last=0;
    const bump=()=>{const n=Date.now();if(n-last>5000){last=n;ss(s=>{if(s.getItem(SK))s.setItem(TK,String(n))})}};
    ["pointerdown","keydown","scroll","touchstart"].forEach(e=>addEventListener(e,bump,{passive:true,capture:true}));
    const chk=()=>{if(!ss(s=>s.getItem(SK)))return kick();if(Date.now()-(+ss(s=>s.getItem(TK))||0)>IDLE){LP.lock();kick()}};
    setInterval(chk,15000);document.addEventListener("visibilitychange",()=>{if(!document.hidden)chk()});
  },
  kick
};

/* ---- login page ---- */
if(document.body.dataset.page==="login"){(async()=>{
  const $=id=>document.getElementById(id),q=new URLSearchParams(location.search);
  let next=q.get("next");if(!PAGES.includes(next))next="index.html";
  if(q.get("lock"))LP.lock();
  const msg=t=>$("msg").textContent=t;
  if(!LP.supported()){$("box").hidden=true;msg("This browser can’t do secure login here. Open the site over HTTPS (or from localhost) in an up-to-date browser.");return}
  if(await LP.key()){location.replace(next);return}
  const first=!LP.exists(),f=$("f");
  $("title").textContent=first?"Create a password":"Unlock";
  $("lead").textContent=first
    ?"This password protects all patient data stored on this device. Choose one with at least 8 characters."
    :"Enter your password to open the tracker.";
  $("cf").hidden=!first;$("cf").querySelector("input").required=first;
  $("pw").autocomplete=first?"new-password":"current-password";
  $("warn").hidden=!first;$("go").textContent=first?"Create password and open":"Unlock";
  let tick;
  const wait=()=>{clearInterval(tick);const left=LP.wait();$("go").disabled=left>0;if(left>0){msg("Too many wrong attempts. Try again in "+left+" s.");tick=setInterval(()=>{const l=LP.wait();if(l<=0){clearInterval(tick);$("go").disabled=false;msg("")}else msg("Too many wrong attempts. Try again in "+l+" s.")},1000)}};
  if(!first)wait();
  f.onsubmit=async e=>{
    e.preventDefault();const pw=$("pw").value;
    if(first){
      if(pw.length<8)return msg("Use at least 8 characters.");
      if(pw!==$("pw2").value)return msg("The two passwords don’t match.");
      $("go").disabled=true;msg("Setting up…");await LP.setup(pw);location.replace(next);return;
    }
    if(LP.wait()>0)return wait();
    $("go").disabled=true;msg("Checking…");
    if(await LP.unlock(pw)){location.replace(next);return}
    LP.fail();$("pw").value="";$("go").disabled=false;msg("Wrong password.");wait();
  };
  if(!first){
    $("reset").hidden=false;
    $("erase").onclick=async()=>{
      if($("sure").value.trim()!=="ERASE")return msg("Type ERASE (in capitals) to confirm.");
      await LP.erase();location.replace("login.html");
    };
  }
})()}
})();
