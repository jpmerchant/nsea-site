const D=__DATA__;
const SX={F:'W',M:'M'};
const MOT=['B','BB','A','AA','AAA','AAAA'];
const EVO=['50 FR','100 FR','200 FR','400 FR','500 FR','800 FR','1000 FR','1500 FR','1650 FR','50 BK','100 BK','200 BK','50 BR','100 BR','200 BR','50 FL','100 FL','200 FL','100 IM','200 IM','400 IM'];
const EVN={FR:'Free',BK:'Back',BR:'Breast',FL:'Fly',IM:'IM'};
const $=id=>document.getElementById(id);
let st={course:'Y',drop:'s',open:null};
$('lg').src=D.logo;$('asof').textContent='Data as of '+D.asOf;
const today=new Date(D.asOf+'T12:00:00');
function fmt(cs){if(cs==null)return'—';const m=Math.floor(cs/6000),s=(cs%6000)/100;return m?m+':'+(s<10?'0':'')+s.toFixed(2):s.toFixed(2)}
function pc(t){if(typeof t==='number')return Math.round(t*100);t=String(t).trim();const p=t.split(':');let s=0;for(const x of p)s=s*60+parseFloat(x);return Math.round(s*100)}
st.cuts=null;
function cutOn(n){return !st.cuts||st.cuts.has(n)}
function cutsLabel(){return !st.cuts?'all standards':(st.cuts.size+' selected')}
function initCuts(onChange){
 const box=$('cutsBox');const css=document.createElement('style');css.textContent='.dd{position:relative}.dd>button{min-width:170px;text-align:left;background:#fff!important;color:#1B2325!important;border:1px solid #c5cfd1!important;font-weight:400!important}.ddp{display:none;position:absolute;top:100%;left:0;z-index:20;background:#fff;border:1px solid #c5cfd1;border-radius:8px;box-shadow:0 6px 20px rgba(0,0,0,.15);padding:8px;width:300px;max-height:60vh;overflow:auto;text-transform:none;letter-spacing:0;font-size:13px;color:#1B2325}.dd.open .ddp{display:block}.ddp .q{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px}.ddp .q button{font-size:11px;padding:2px 7px;background:#e6f3f1;color:#006A5C;border:0;border-radius:5px;cursor:pointer}.ddp label{display:flex!important;flex-direction:row!important;align-items:center;gap:6px;padding:2px 0;font-size:13px!important;text-transform:none!important;letter-spacing:0!important;color:#1B2325!important}.ddp h4{margin:8px 0 2px;font:600 10px Inter;text-transform:uppercase;letter-spacing:.08em;color:#676d70}.ddp .chip{display:inline-block;font-size:11px;font-weight:700;padding:1px 6px;border-radius:5px;color:#fff}@media print{.dd{display:none}}';document.head.appendChild(css);
 const seen={};for(const sx in D.std)for(const g in D.std[sx])for(const ev in D.std[sx][g])for(const r of D.std[sx][g][ev])if(!seen[r[0]])seen[r[0]]=r[2];
 const mot=MOT.filter(n=>seen[n]),oth=Object.keys(seen).filter(n=>!MOT.includes(n)).sort();
 const line=n=>`<label><input type="checkbox" value="${n}" checked><span class="chip c-${seen[n]}">${n}</span></label>`;
 box.className='dd';box.innerHTML=`<button type="button" id="cutsBtn"></button><div class="ddp"><div class="q"><button type="button" data-q="all">All</button><button type="button" data-q="mot">Motivational only</button><button type="button" data-q="oth">Championship / qualifying only</button><button type="button" data-q="none">Clear</button></div><h4>Motivational</h4>${mot.map(line).join('')}<h4>Championship, qualifying &amp; other</h4>${oth.map(line).join('')}</div>`;
 const bx=[...box.querySelectorAll('input')],btn=$('cutsBtn');
 const apply=()=>{const on=bx.filter(b=>b.checked).map(b=>b.value);st.cuts=on.length===bx.length?null:new Set(on);btn.textContent=(st.cuts?on.length+' of '+bx.length+' selected':'All standards')+' ▾';onChange()};
 bx.forEach(b=>b.onchange=apply);
 box.querySelectorAll('[data-q]').forEach(q=>q.onclick=()=>{const k=q.dataset.q;bx.forEach(b=>b.checked=k==='all'||(k==='mot'&&MOT.includes(b.value))||(k==='oth'&&!MOT.includes(b.value)));apply()});
 btn.onclick=e=>{e.stopPropagation();box.classList.toggle('open')};document.addEventListener('click',e=>{if(!box.contains(e.target))box.classList.remove('open')});
 btn.textContent='All standards ▾';
}
function ageOf(s,add){let a;if(s.bd){const b=new Date(s.bd+'T12:00:00');a=Math.floor((today-b)/(365.25*864e5))}else if(s.a0!=null)a=s.a0;else a=s.sw[s.sw.length-1][5];return a+add}
function grpOf(a){return a<=10?'10&U':a<=12?'11-12':a<=14?'13-14':a<=16?'15-16':'17-18'}
function seasonOf(d){const y=+d.slice(0,4),m=+d.slice(5,7);return m>=9?y:y-1}
function seasLbl(y){return y+'-'+String(y+1).slice(2)}
function dfmt(d){const x=new Date(d+'T12:00:00');return x.toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'})}
function stds(s,age,ev){const g=grpOf(age);let L=(D.std[SX[s.sx]]?.[g]?.[ev]||[]).slice();if(age>=17)L=L.concat(D.std[SX[s.sx]]?.['Open']?.[ev]||[]);
 const seen={};const o=[];for(const r of L){const c=pc(r[1]);const k=r[0]+c;if(seen[k]||isNaN(c))continue;seen[k]=1;o.push({n:r[0],cs:c,k:r[2]})}
 o.sort((a,b)=>b.cs-a.cs);return o}
function recOf(kind,s,age,ev){const R=D.rec[kind][st.course][s.sx];if(!R)return null;return (R[grpOf(age)]?.[ev])||(age>=17&&R['Open']?.[ev])||null}
function build(s){
 const age=ageOf(s,+$('ageb').value),seas=$('seas').value;
 const rows=[];
 for(const ev of EVO){
  const sw=s.sw.filter(x=>x[0]===ev&&x[1]===st.course&&(seas==='all'||seasonOf(x[2])==+seas));
  if(!sw.length)continue;
  let best=sw[0];for(const x of sw)if(x[3]<best[3]||(x[3]===best[3]&&x[2]<best[2]))best=x;
  const last=sw[sw.length-1];
  const all=st.course==='Y'?stds(s,age,ev).filter(r=>cutOn(r.n)):[];
  const met=all.filter(r=>best[3]<=r.cs);
  const mets=met.filter(r=>MOT.includes(r.n));
  const topMot=mets.length?mets.reduce((a,b)=>b.cs<a.cs?b:a):null;
  const topAny=met.length?met.reduce((a,b)=>b.cs<a.cs?b:a):null;
  let pool=all.filter(r=>best[3]>r.cs);
  const next=pool.length?pool.reduce((a,b)=>b.cs>a.cs?b:a):null;
  let prev=null;const prevPool=all.filter(r=>best[3]<=r.cs&&(!next||r.cs>next.cs));
  if(prevPool.length)prev=prevPool.reduce((a,b)=>b.cs<a.cs?b:a);
  let frac=null;if(next){const p=prev?prev.cs:Math.round(next.cs*1.25);frac=Math.max(0,Math.min(1,(p-best[3])/(p-next.cs)))}
  rows.push({ev,best,last,all,met,topMot,topAny,next,frac,gap:next?best[3]-next.cs:null,n:sw.length,
   nrec:recOf('nsea',s,age,ev),srec:recOf('state',s,age,ev),sw});
 }
 return {age,rows,grp:grpOf(age)}}

// Age on a date without a birth date (console pages, Dec 2 2026): ages come on a half-monthly grid plus every qualifying
// meet's first day (D.ageGrid / s.ag); the latest grid date on or before the date is used. null when not on the grid.
function ageAt(s,iso){if(!s.ag||!D.ageGrid)return null;let i=-1;for(let j=0;j<D.ageGrid.length;j++){if(D.ageGrid[j]<=iso)i=j;else break}return i<0?null:s.ag[i]}
