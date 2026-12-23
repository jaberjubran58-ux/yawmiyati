'use strict';
/* يومياتي — محفظة شخصية: مدخول، مصروف، إدانة واستدانة، صحة ودواء.
   البيانات كلها على الهاتف (localStorage) مع نسخ احتياطي واستعادة وتصدير. */
const KEY='yawmiyati-v1';
const $=s=>document.querySelector(s);
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);
const today=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');};
const MONTHS=['كانون الثاني','شباط','آذار','نيسان','أيار','حزيران','تموز','آب','أيلول','تشرين الأول','تشرين الثاني','كانون الأول'];
const CUR={'SYP':'ل.س','USD':'$'};
function fmt(n,cur){return (Math.round((+n||0)*100)/100).toLocaleString('en-US')+' '+(CUR[cur]||cur||'ل.س');}
function fmtDate(d){if(!d)return '';const p=d.split('-');return p.length===3?(+p[2])+' '+MONTHS[+p[1]-1]+' '+p[0]:d;}

/* ---------- سعر الدولار (المصدر: الليرة اليوم sp-today.com) ---------- */
const USD_SRC='https://sp-today.com/currency/us-dollar';
const USD_SRC_EN='https://sp-today.com/en/currency/us-dollar';
let usdBusy=false,usdMsg='',usdMsgKind='',usdLastTry=0,convUsdVal='',convSypVal='';
function usdRate(){return (typeof S!=='undefined'&&S.usd&&+S.usd.buy>0&&+S.usd.sell>0)?S.usd:null;}
function fmtUSD(n){const v=Math.round((+n||0)*100)/100;return '$'+v.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});}
function toUSD(amount,cur){const r=usdRate();amount=+amount||0;
  if(cur==='USD')return amount;
  return r?amount/r.sell:null;}
function equivText(amount,cur){const r=usdRate();amount=+amount||0;
  if(!r||!amount)return '';
  return cur==='USD'?'≈ '+fmt(amount*r.buy,'SYP'):'≈ '+fmtUSD(amount/r.sell);}
function sumsEquivText(m){let total=0,has=false;
  for(const c of Object.keys(m)){const v=toUSD(m[c],c);if(v===null)return '';total+=v;has=true;}
  return has?'≈ '+fmtUSD(total):'';}
function fmtDateTime(iso){if(!iso)return '';const d=new Date(iso);if(isNaN(d))return '';
  return d.getDate()+' '+MONTHS[d.getMonth()]+' '+d.getFullYear()+'، الساعة '+
    String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0');}
function normalizeUsdText(text){
  let t=String(text||'');
  /* أرقام عربية مشرقية ومغربية، وفاصلة عشرية عربية */
  t=t.replace(/[٠-٩]/g,d=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d))
     .replace(/[۰-۹]/g,d=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
     .replace(/٫/g,'.').replace(/٬/g,'');
  /* كيانات HTML الشائعة ثم إزالة الوسوم حتى لا تقطع الأرقام عن عناوينها */
  t=t.replace(/&nbsp;|&#160;/gi,' ').replace(/&amp;/gi,'&')
     .replace(/&#(\d+);/g,(m,n)=>String.fromCharCode(+n))
     .replace(/<[^>]*>/g,' ');
  /* فاصلة الآلاف تُحذف، والفاصلة العشرية (رقم أو رقمان بعدها) تصير نقطة */
  t=t.replace(/(\d),(?=\d{3}(?:\D|$))/g,'$1')
     .replace(/(\d),(?=\d{1,2}(?:\D|$))/g,'$1.');
  return t.replace(/[ \t\r\n]+/g,' ');
}
function validUsdRate(buy,sell){
  buy=parseFloat(buy);sell=parseFloat(sell);
  if(!(buy>0&&sell>0))return null;
  /* إن جاء الرقمان بالليرة القديمة (مثل 14300/14500) نحوّلهما للجديدة */
  if(buy>=5000&&sell>=5000){buy/=100;sell/=100;}
  if(buy>=50&&buy<=1000&&sell>=buy&&sell<=1000&&sell-buy<=Math.max(10,buy*0.25))
    return{buy:Math.round(buy*100)/100,sell:Math.round(sell*100)/100};
  return null;
}
function parseUsdRate(text){
  if(!text)return null;
  const t=normalizeUsdText(text);
  const N='([0-9]+(?:\\.[0-9]+)?)';
  const pats=[
    /* شراء 143.00 ل.س جديدة ... بيع/مبيع 145.00 ل.س جديدة */
    new RegExp('شراء[^0-9]{0,60}'+N+'\\s*ل\\.س جديدة[\\s\\S]{0,160}?(?:بيع|مبيع)[^0-9]{0,60}'+N+'\\s*ل\\.س جديدة'),
    /* Buy 143.00 SYP (new) ... Sell 145.00 SYP (new) */
    new RegExp('Buy[^0-9]{0,60}'+N+'\\s*SYP \\(new\\)[\\s\\S]{0,160}?Sell[^0-9]{0,60}'+N+'\\s*SYP \\(new\\)','i'),
    /* جدول التحويل: 1 USD | 143.00 ل.س جديدة | 145.00 ل.س جديدة */
    new RegExp('1\\s*USD\\s*\\|?\\s*'+N+'\\s*(?:ل\\.س جديدة|SYP \\(new\\))\\s*\\|?\\s*'+N+'\\s*(?:ل\\.س جديدة|SYP \\(new\\))','i'),
    /* صياغة الأسئلة الشائعة: 143.00 ليرة جديدة (14300 قديمة) للشراء و145.00 ... للبيع */
    new RegExp(N+'\\s*(?:ليرة جديدة|new SYP)[^0-9]{0,40}(?:\\(?[0-9]+\\s*(?:قديمة|old)\\)?)?\\s*(?:للشراء|for buying)[\\s\\S]{0,80}?'+N+'\\s*(?:ليرة جديدة|new SYP)[^0-9]{0,40}(?:\\(?[0-9]+\\s*(?:قديمة|old)\\)?)?\\s*(?:للبيع|للمبيع|for selling)','i'),
    /* شراء/مبيع بلا لاحقة عملة، وبينهما مسافة قصيرة */
    new RegExp('شراء[^0-9]{0,30}'+N+'[\\s\\S]{0,120}?(?:بيع|مبيع)[^0-9]{0,30}'+N),
    new RegExp('\\bBuy\\b[^0-9]{0,30}'+N+'[\\s\\S]{0,120}?\\bSell\\b[^0-9]{0,30}'+N,'i'),
    /* بيانات JSON مضمّنة في الصفحة */
    new RegExp('"buy(?:Price|Rate|_price|_rate)?"\\s*:\\s*"?'+N+'"?[\\s\\S]{0,240}?"sell(?:Price|Rate|_price|_rate)?"\\s*:\\s*"?'+N+'"?','i'),
    new RegExp('"buying"\\s*:\\s*"?'+N+'"?[\\s\\S]{0,240}?"selling"\\s*:\\s*"?'+N+'"?','i')
  ];
  for(const p of pats){const m=t.match(p);if(!m)continue;
    const r=validUsdRate(m[1],m[2]);if(r)return r;}
  return null;
}
/* مسارات القراءة: المصدر نفسه «الليرة اليوم» دائماً، لكن القراءة المباشرة
   من المتصفح محجوبة بـCORS وقارئ Jina لا يرسل ترويسات CORS، فنجرّب عدة
   وسطاء قراءة عامين بلا مفتاح بالتوازي وأول قراءة صحيحة تفوز. */
function usdAttempts(){
  const bust='?_='+Date.now();
  const ar=USD_SRC+bust, en=USD_SRC_EN+bust, enc=encodeURIComponent;
  return [
    {via:'allorigins', url:'https://api.allorigins.win/raw?url='+enc(ar)},
    {via:'cors-worker', url:'https://test.cors.workers.dev/?'+ar},
    {via:'allorigins-json', url:'https://api.allorigins.win/get?url='+enc(ar), unwrap:true},
    {via:'cors-lol', url:'https://api.cors.lol/?url='+enc(ar)},
    {via:'jina', url:'https://r.jina.ai/'+USD_SRC},
    {via:'direct', url:ar},
    {via:'allorigins-en', url:'https://api.allorigins.win/raw?url='+enc(en)},
    {via:'cors-anywhere', url:'https://cors-anywhere.com/'+ar},
    {via:'whateverorigin', url:'https://www.whateverorigin.org/get?url='+enc(ar), unwrap:true}
  ];
}
async function tryUsdAttempt(a,controllers){
  const ctl=new AbortController();controllers.push(ctl);
  const timer=setTimeout(()=>ctl.abort(),12000);
  try{
    const res=await fetch(a.url,{cache:'no-store',signal:ctl.signal});
    if(!res.ok)return null;
    let text=await res.text();
    if(a.unwrap){try{const j=JSON.parse(text);text=j.contents||j.content||text;}catch(e){}}
    const rate=parseUsdRate(text);
    return rate?{rate,via:a.via}:null;
  }catch(e){return null;}
  finally{clearTimeout(timer);}
}
async function fetchUsd(){
  if(usdBusy)return;
  usdBusy=true;usdLastTry=Date.now();
  usdMsg='جارٍ جلب السعر الحي من «الليرة اليوم»…';usdMsgKind='';
  if(view==='home')render();
  const controllers=[], attempts=usdAttempts();
  const got=await new Promise(resolve=>{
    let pending=attempts.length, done=false;
    attempts.forEach(a=>{
      tryUsdAttempt(a,controllers).then(r=>{
        if(done)return;
        if(r){done=true;controllers.forEach(c=>{try{c.abort();}catch(e){}});resolve(r);}
        else if(--pending<=0){done=true;resolve(null);}
      });
    });
  });
  usdBusy=false;
  if(got){
    S.usd={buy:got.rate.buy,sell:got.rate.sell,updatedAt:new Date().toISOString(),source:'live',via:got.via};
    usdMsg='تم تحديث السعر الآن من «الليرة اليوم» ✓';usdMsgKind='green';save();
  }else{
    const r=usdRate();
    usdMsgKind='amber';
    usdMsg=r?('تعذّر الجلب الحي الآن، فالسعر الظاهر هو آخر سعر محفوظ من '+fmtDateTime(r.updatedAt)+' وليس بالضرورة أحدث سعر. جرّب «تحديث السعر» بعد قليل أو أدخله يدوياً.')
            :'تعذّر الجلب الحي الآن ولم يُحفظ أي سعر بعد. تأكد من الاتصال وجرّب «تحديث السعر» مرة أخرى، أو أدخل السعر يدوياً.';
  }
  if(view==='home')render();
}
function usdCard(){
  const r=usdRate();
  const body=r?`
    <div class="usdvals">
      <div class="usdval"><div class="lbl">شراء</div><div class="v">${fmt(r.buy,'SYP')}</div><div class="sub">ل.س جديدة</div></div>
      <div class="usdval"><div class="lbl">مبيع</div><div class="v">${fmt(r.sell,'SYP')}</div><div class="sub">ل.س جديدة</div></div>
    </div>
    <div class="usdmeta">آخر تحديث ناجح: ${fmtDateTime(r.updatedAt)} (${r.source==='manual'?'إدخال يدوي':'جلب حي من «الليرة اليوم»'})${(Date.now()-new Date(r.updatedAt).getTime()>3*60*60*1000)?'<br>هذا السعر قد لا يكون أحدث سعر الآن — اضغط «تحديث السعر».':''}<br>
    المصدر: «الليرة اليوم» <a href="${USD_SRC}" target="_blank" rel="noopener">sp-today.com</a> — التحويلات في التطبيق تقريبية بهذا السعر.</div>
    <div class="usdconv">
      <div><label>دولار $</label><input id="conv-usd" type="number" inputmode="decimal" min="0" step="any" value="${esc(convUsdVal)}" placeholder="100" oninput="convFrom('usd')"></div>
      <div class="usdarrow">⇄</div>
      <div><label>ليرة سورية جديدة</label><input id="conv-syp" type="number" inputmode="decimal" min="0" step="any" value="${esc(convSypVal)}" placeholder="${Math.round(100*r.buy).toLocaleString('en-US')}" oninput="convFrom('syp')"></div>
    </div>`
  :`<div class="usdmeta">لا يوجد سعر محفوظ بعد. اضغط «تحديث السعر» لجلبه حياً من «الليرة اليوم» (sp-today.com)، أو أدخله يدوياً.<br>
    المصدر: <a href="${USD_SRC}" target="_blank" rel="noopener">sp-today.com</a></div>`;
  return `<div class="usdcard">
    <div class="usdhead"><span>💵 سعر الدولار</span><span class="badge navy">الليرة اليوم</span></div>
    ${body}
    ${usdMsg?`<div class="alert ${usdMsgKind==='green'?'green':'amber'}" style="margin:10px 0 0">${esc(usdMsg)}</div>`:''}
    <div class="usdbtns">
      <button class="btn primary" ${usdBusy?'disabled':''} onclick="fetchUsd()">${usdBusy?'جارٍ التحديث…':'🔄 تحديث السعر'}</button>
      <button class="btn ghost" onclick="usdForm()">✏️ إدخال يدوي</button>
    </div>
  </div>`;
}
function convFrom(side){
  const r=usdRate();if(!r)return;
  const u=$('#conv-usd'),s=$('#conv-syp');if(!u||!s)return;
  if(side==='usd'){convUsdVal=u.value;const v=parseFloat(u.value);
    convSypVal=v>0?String(Math.round(v*r.buy*100)/100):'';s.value=convSypVal;}
  else{convSypVal=s.value;const v=parseFloat(s.value);
    convUsdVal=v>0?String(Math.round(v/r.sell*100)/100):'';u.value=convUsdVal;}
}
function usdForm(){
  const r=usdRate();
  openSheet(`<h3>💵 سعر الدولار — إدخال يدوي</h3>
  <p style="color:var(--muted);margin:0">بالليرة السورية الجديدة، كما في «الليرة اليوم» (sp-today.com). يُحفظ مع تاريخه ويُستعمل في التحويلات حتى ينجح تحديث حي.</p>
  <div class="two"><div><label>شراء</label><input id="f-usdbuy" type="number" inputmode="decimal" min="0" step="any" value="${r?r.buy:''}" placeholder="142"></div>
  <div><label>مبيع</label><input id="f-usdsell" type="number" inputmode="decimal" min="0" step="any" value="${r?r.sell:''}" placeholder="144"></div></div>
  <div class="btnrow"><button class="btn ghost" onclick="closeSheet()">إلغاء</button>
  <button class="btn primary" onclick="saveUsdManual()">حفظ السعر</button></div>`);
}
function saveUsdManual(){
  const buy=parseFloat($('#f-usdbuy').value),sell=parseFloat($('#f-usdsell').value);
  if(!(buy>0&&sell>0)){alert('اكتب سعري الشراء والمبيع.');return;}
  if(sell<buy){alert('سعر المبيع عادة أعلى من الشراء أو يساويه. راجع الرقمين.');return;}
  S.usd={buy,sell,updatedAt:new Date().toISOString(),source:'manual'};
  usdMsg='حُفظ السعر اليدوي ✓';usdMsgKind='green';save();closeSheet();render();
}
function updConv(amountId,curId,fixedCur){
  const el=$('#conv-hint');if(!el)return;
  const amount=parseFloat(($('#'+amountId)||{}).value);
  const cur=fixedCur||(($('#'+curId)||{}).value);
  if(!(amount>0)){el.textContent='';return;}
  el.textContent=usdRate()?('يعادل تقريباً '+equivText(amount,cur).replace('≈ ','')+' بسعر الدولار المحفوظ')
    :'لا سعر دولار محفوظ بعد — حدّثه من الرئيسية لتظهر المعادلة.';
}

function seed(){return {
  incomeCats:['راتب','عمل إضافي','مساعدة','بيع','غيره'],
  expenseCats:['بيت','أكل وشرب','مواصلات','صحة ودواء','كنيسة','أقساط وفواتير','لبس','غيره'],
  tx:[], debts:[],
  meds:[
    {id:uid(),name:'لوزارتيك',time:'10:00',note:'صباحاً'},
    {id:uid(),name:'بيزوكاند',time:'22:00',note:'مساءً'},
    {id:uid(),name:'أملودبين',time:'22:00',note:'مساءً'}
  ],
  medLog:{}, measures:[], notes:[], usd:null
};}
let S;
try{S=JSON.parse(localStorage.getItem(KEY))||seed();}catch(e){S=seed();}
['incomeCats','expenseCats','tx','debts','meds','measures','notes'].forEach(k=>{if(!Array.isArray(S[k]))S[k]=seed()[k];});
if(!S.medLog||typeof S.medLog!=='object')S.medLog={};
if(!S.usd||!(+S.usd.buy>0&&+S.usd.sell>0))S.usd=null;
function save(){localStorage.setItem(KEY,JSON.stringify(S));}
save();

let view='home';
let curMonth=today().slice(0,7); /* YYYY-MM */
let filterCat='الكل', query='';
let debtTab='all';
let healthDate=today();

function monthTx(type){return S.tx.filter(t=>t.type===type&&t.date&&t.date.slice(0,7)===curMonth);}
function sumsBy(list){const m={};list.forEach(t=>{m[t.currency]=(m[t.currency]||0)+(+t.amount||0);});return m;}
function sumsText(m){const ks=Object.keys(m);return ks.length?ks.map(k=>fmt(m[k],k)).join(' + '):fmt(0,'SYP');}
function shiftMonth(n){let[y,mo]=curMonth.split('-').map(Number);mo+=n;if(mo<1){mo=12;y--;}if(mo>12){mo=1;y++;}curMonth=y+'-'+String(mo).padStart(2,'0');render();}
function monthBar(){const[y,mo]=curMonth.split('-').map(Number);
  return `<div class="monthbar"><button onclick="shiftMonth(-1)">‹ السابق</button><div class="m">${MONTHS[mo-1]} ${y}</div><button onclick="shiftMonth(1)">التالي ›</button></div>`;}
function debtPaid(d){return (d.payments||[]).reduce((a,p)=>a+(+p.amount||0),0);}
function debtLeft(d){return Math.max(0,(+d.amount||0)-debtPaid(d));}
function debtDone(d){return debtLeft(d)<=0;}
function daysTo(due){if(!due)return null;const a=new Date(today()+'T00:00:00'),b=new Date(due+'T00:00:00');return Math.round((b-a)/86400000);}

function render(){
  const app=$('#app');
  if(view==='home')app.innerHTML=viewHome();
  else if(view==='in')app.innerHTML=viewTx('in');
  else if(view==='out')app.innerHTML=viewTx('out');
  else if(view==='debts')app.innerHTML=viewDebts();
  else if(view==='health')app.innerHTML=viewHealth();
  else if(view==='backup')app.innerHTML=viewBackup();
  window.scrollTo(0,0);
}
function go(v){view=v;filterCat='الكل';query='';render();}
function backBtn(){return `<button class="back" onclick="go('home')">→ رجوع</button>`;}

function viewHome(){
  const inc=sumsBy(monthTx('in')),out=sumsBy(monthTx('out'));
  const curs=[...new Set([...Object.keys(inc),...Object.keys(out)])];
  const restMap={};curs.forEach(c=>restMap[c]=(inc[c]||0)-(out[c]||0));
  const rest=curs.length?curs.map(c=>fmt(restMap[c],c)).join(' + '):fmt(0,'SYP');
  const mine=S.debts.filter(d=>d.dir==='mine'&&!debtDone(d));
  const theirs=S.debts.filter(d=>d.dir==='theirs'&&!debtDone(d));
  const mineMap=sumsBy(mine.map(d=>({amount:debtLeft(d),currency:d.currency})));
  const theirsMap=sumsBy(theirs.map(d=>({amount:debtLeft(d),currency:d.currency})));
  const mineSum=sumsText(mineMap)+(sumsEquivText(mineMap)?' ('+sumsEquivText(mineMap)+')':'');
  const theirsSum=sumsText(theirsMap)+(sumsEquivText(theirsMap)?' ('+sumsEquivText(theirsMap)+')':'');
  let alerts='';
  S.debts.filter(d=>!debtDone(d)&&d.due).sort((a,b)=>a.due<b.due?-1:1).forEach(d=>{
    const dd=daysTo(d.due);
    if(dd<0)alerts+=`<div class="alert red">⏰ تأخّر الاستحقاق: ${d.dir==='mine'?'لك عند':'عليك لـ'} <b>${esc(d.name)}</b> مبلغ ${fmt(debtLeft(d),d.currency)}، كان الاستحقاق ${fmtDate(d.due)}.</div>`;
    else if(dd<=7)alerts+=`<div class="alert amber">⏳ قرب الاستحقاق: ${d.dir==='mine'?'لك عند':'عليك لـ'} <b>${esc(d.name)}</b> مبلغ ${fmt(debtLeft(d),d.currency)}، الاستحقاق ${dd===0?'اليوم':dd===1?'غداً':'بعد '+dd+' أيام'} (${fmtDate(d.due)}).</div>`;
  });
  const log=S.medLog[today()]||{};
  const medsToday=S.meds.length?`<div class="sect">💊 أدويتي اليوم</div>`+S.meds.slice().sort((a,b)=>a.time<b.time?-1:1).map(m=>`
    <div class="checkline ${log[m.id]?'done':''}" onclick="toggleMed('${m.id}')">
      <div class="box">${log[m.id]?'✓':''}</div>
      <div class="grow"><b>${esc(m.name)}</b> <span style="color:var(--muted)">${esc(m.time)} ${esc(m.note||'')}</span></div>
      <span class="badge ${log[m.id]?'green':'amber'}">${log[m.id]?'أخذته':'لسّا'}</span>
    </div>`).join(''):'';
  return `${monthBar()}
  ${usdCard()}
  <div class="sum">
    <div class="box"><div class="lbl">المدخول</div><div class="val in">${sumsText(inc)}</div>${sumsEquivText(inc)?`<div class="sub">${sumsEquivText(inc)}</div>`:''}</div>
    <div class="box"><div class="lbl">المصروف</div><div class="val out">${sumsText(out)}</div>${sumsEquivText(out)?`<div class="sub">${sumsEquivText(out)}</div>`:''}</div>
    <div class="box"><div class="lbl">الباقي</div><div class="val">${rest}</div><div class="sub">مدخول ناقص مصروف${sumsEquivText(restMap)?' — '+sumsEquivText(restMap):''}</div></div>
  </div>
  ${alerts}
  <div class="grid">
    <button class="navcard" onclick="go('in')"><div class="ic">💰</div><div class="t">المدخول</div><div class="s">مصادر الدخل ومجموع كل شهر</div></button>
    <button class="navcard" onclick="go('out')"><div class="ic">🧾</div><div class="t">المصروف</div><div class="s">مكان وسبب الصرف ومجموع كل شهر</div></button>
    <button class="navcard" onclick="go('debts')"><div class="ic">🤝</div><div class="t">الإدانة والاستدانة</div><div class="s">لي: ${mineSum}<br>عليّ: ${theirsSum}</div></button>
    <button class="navcard" onclick="go('health')"><div class="ic">❤️</div><div class="t">صحة ودواء</div><div class="s">أدويتي وقياساتي وملاحظاتي</div></button>
  </div>
  ${medsToday}
  <button class="addbtn" onclick="go('backup')">💾 النسخ الاحتياطي والتصدير</button>`;
}
function toggleMed(id){const d=today();S.medLog[d]=S.medLog[d]||{};S.medLog[d][id]=!S.medLog[d][id];save();render();}

/* ---------- المدخول والمصروف ---------- */
function viewTx(type){
  const cats=type==='in'?S.incomeCats:S.expenseCats;
  let list=monthTx(type).slice().sort((a,b)=>a.date<b.date?1:-1);
  const byCat={};list.forEach(t=>{byCat[t.cat]=byCat[t.cat]||{};byCat[t.cat][t.currency]=(byCat[t.cat][t.currency]||0)+(+t.amount||0);});
  let shown=list;
  if(filterCat!=='الكل')shown=shown.filter(t=>t.cat===filterCat);
  if(query)shown=shown.filter(t=>(t.cat+' '+(t.note||'')+' '+t.amount).includes(query));
  const totalMap=sumsBy(list);
  const total=sumsText(totalMap);
  return `${backBtn()}<h2 class="page">${type==='in'?'💰 المدخول':'🧾 المصروف'}</h2>${monthBar()}
  <div class="totals"><div class="line"><span>مجموع الشهر</span><b>${total}${sumsEquivText(totalMap)?' <span class="eq">'+sumsEquivText(totalMap)+'</span>':''}</b></div>
  ${Object.keys(byCat).map(c=>`<div class="line"><span>${esc(c)}</span><span>${sumsText(byCat[c])}${sumsEquivText(byCat[c])?' <span class="eq">'+sumsEquivText(byCat[c])+'</span>':''}</span></div>`).join('')||'<div class="line"><span>لا شيء بعد في هذا الشهر</span></div>'}</div>
  <button class="addbtn" onclick="txForm('${type}')">${type==='in'?'+ أضف مدخولاً':'+ أضف مصروفاً'}</button>
  <input class="search" placeholder="ابحث بالسبب أو الملاحظة أو المبلغ…" value="${esc(query)}" oninput="query=this.value;renderKeep(this)">
  <div class="chips">${['الكل',...cats].map(c=>`<button class="chip ${filterCat===c?'on':''}" onclick="filterCat='${esc(c)}';render()">${esc(c)}</button>`).join('')}
  <button class="chip" onclick="catForm('${type}')">+ قسم جديد</button></div>
  ${shown.length?shown.map(t=>`<div class="row"><div class="grow">
    <div class="t">${esc(t.cat)}</div>
    <div class="s">${fmtDate(t.date)}${t.note?' — '+esc(t.note):''}</div></div>
    <div><div class="amt ${type}">${type==='in'?'+':'−'}${fmt(t.amount,t.currency)}</div>${equivText(t.amount,t.currency)?`<div class="eq">${equivText(t.amount,t.currency)}</div>`:''}</div>
    <button class="iconbtn" onclick="txForm('${type}','${t.id}')">✏️</button>
    <button class="iconbtn" onclick="delTx('${t.id}')">🗑️</button></div>`).join('')
  :'<div class="empty">لا يوجد شيء هنا بعد.<br>اضغط زر الإضافة وسجّل أول واحد.</div>'}`;
}
function renderKeep(el){const v=el.value,pos=el.selectionStart;render();const n=document.querySelector('.search');if(n){n.focus();n.setSelectionRange(pos,pos);}}
function txForm(type,id){
  const t=id?S.tx.find(x=>x.id===id):null;
  const cats=type==='in'?S.incomeCats:S.expenseCats;
  openSheet(`<h3>${t?'تعديل':'إضافة'} ${type==='in'?'مدخول':'مصروف'}</h3>
  <label>${type==='in'?'مصدر الدخل':'مكان / سبب الصرف'}</label>
  <select id="f-cat">${cats.map(c=>`<option ${t&&t.cat===c?'selected':''}>${esc(c)}</option>`).join('')}</select>
  <div class="two"><div><label>المبلغ</label><input id="f-amount" type="number" inputmode="decimal" min="0" step="any" value="${t?t.amount:''}" placeholder="0" oninput="updConv('f-amount','f-cur')"></div>
  <div><label>العملة</label><select id="f-cur" onchange="updConv('f-amount','f-cur')"><option value="SYP" ${!t||t.currency==='SYP'?'selected':''}>ليرة سورية</option><option value="USD" ${t&&t.currency==='USD'?'selected':''}>دولار $</option></select></div></div>
  <div id="conv-hint" class="convhint"></div>
  <label>التاريخ</label><input id="f-date" type="date" value="${t?t.date:today()}">
  <label>ملاحظة (اختياري)</label><input id="f-note" value="${t?esc(t.note||''):''}" placeholder="مثلاً: راتب شهر…">
  <div class="btnrow"><button class="btn ghost" onclick="closeSheet()">إلغاء</button>
  <button class="btn primary" onclick="saveTx('${type}','${id||''}')">حفظ</button></div>`);
  updConv('f-amount','f-cur');
}
function saveTx(type,id){
  const amount=parseFloat($('#f-amount').value);
  if(!(amount>0)){alert('اكتب مبلغاً صحيحاً أكبر من صفر.');return;}
  const data={type,cat:$('#f-cat').value,amount,currency:$('#f-cur').value,date:$('#f-date').value||today(),note:$('#f-note').value.trim()};
  if(id){Object.assign(S.tx.find(x=>x.id===id),data);}
  else S.tx.push({id:uid(),...data});
  curMonth=data.date.slice(0,7);save();closeSheet();render();
}
function delTx(id){if(confirm('حذف هذا السجل نهائياً؟')){S.tx=S.tx.filter(x=>x.id!==id);save();render();}}
function catForm(type){
  openSheet(`<h3>قسم جديد ${type==='in'?'للمدخول':'للمصروف'}</h3>
  <label>اسم القسم</label><input id="f-newcat" placeholder="${type==='in'?'مثلاً: أجرة بيت':'مثلاً: بنزين'}">
  <div class="btnrow"><button class="btn ghost" onclick="closeSheet()">إلغاء</button>
  <button class="btn primary" onclick="saveCat('${type}')">إضافة</button></div>
  <div class="sect">الأقسام الحالية</div>
  ${(type==='in'?S.incomeCats:S.expenseCats).map(c=>`<div class="row"><div class="grow"><div class="t">${esc(c)}</div></div>
  <button class="iconbtn" onclick="renameCat('${type}','${esc(c)}')">✏️</button>
  <button class="iconbtn" onclick="delCat('${type}','${esc(c)}')">🗑️</button></div>`).join('')}`);
}
function saveCat(type){const v=$('#f-newcat').value.trim();if(!v)return;
  const arr=type==='in'?S.incomeCats:S.expenseCats;
  if(!arr.includes(v))arr.push(v);save();closeSheet();render();}
function renameCat(type,old){const v=prompt('الاسم الجديد للقسم:',old);if(!v||!v.trim())return;
  const arr=type==='in'?S.incomeCats:S.expenseCats;
  const i=arr.indexOf(old);if(i>=0)arr[i]=v.trim();
  S.tx.forEach(t=>{if(t.type===type&&t.cat===old)t.cat=v.trim();});
  save();closeSheet();render();}
function delCat(type,c){if(!confirm('حذف قسم «'+c+'»؟ السجلات القديمة تبقى كما هي.'))return;
  if(type==='in')S.incomeCats=S.incomeCats.filter(x=>x!==c);else S.expenseCats=S.expenseCats.filter(x=>x!==c);
  if(filterCat===c)filterCat='الكل';save();closeSheet();render();}

/* ---------- الإدانة والاستدانة ---------- */
function viewDebts(){
  const mine=S.debts.filter(d=>d.dir==='mine'),theirs=S.debts.filter(d=>d.dir==='theirs');
  const mineLeftMap=sumsBy(mine.filter(d=>!debtDone(d)).map(d=>({amount:debtLeft(d),currency:d.currency})));
  const theirsLeftMap=sumsBy(theirs.filter(d=>!debtDone(d)).map(d=>({amount:debtLeft(d),currency:d.currency})));
  const mineLeft=sumsText(mineLeftMap);
  const theirsLeft=sumsText(theirsLeftMap);
  let list=S.debts.slice().sort((a,b)=>(debtDone(a)-debtDone(b))||(a.due||'9999')<(b.due||'9999')?-1:1);
  if(debtTab==='mine')list=list.filter(d=>d.dir==='mine');
  if(debtTab==='theirs')list=list.filter(d=>d.dir==='theirs');
  if(debtTab==='open')list=list.filter(d=>!debtDone(d));
  if(query)list=list.filter(d=>(d.name+' '+(d.reason||'')).includes(query));
  return `${backBtn()}<h2 class="page">🤝 الإدانة والاستدانة</h2>
  <div class="sum" style="grid-template-columns:1fr 1fr">
    <div class="box"><div class="lbl">لي عند الناس (الباقي)</div><div class="val in">${mineLeft}</div>${sumsEquivText(mineLeftMap)?`<div class="sub">${sumsEquivText(mineLeftMap)}</div>`:''}</div>
    <div class="box"><div class="lbl">عليّ للناس (الباقي)</div><div class="val out">${theirsLeft}</div>${sumsEquivText(theirsLeftMap)?`<div class="sub">${sumsEquivText(theirsLeftMap)}</div>`:''}</div>
  </div>
  <button class="addbtn" onclick="debtForm()">+ أضف ديناً</button>
  <input class="search" placeholder="ابحث باسم الدائن أو المدين أو السبب…" value="${esc(query)}" oninput="query=this.value;renderKeep(this)">
  <div class="chips">${[['all','الكل'],['mine','لي'],['theirs','عليّ'],['open','غير مسدّد']].map(([k,l])=>`<button class="chip ${debtTab===k?'on':''}" onclick="debtTab='${k}';render()">${l}</button>`).join('')}</div>
  ${list.length?list.map(d=>{const left=debtLeft(d),paid=debtPaid(d),done=debtDone(d),dd=daysTo(d.due);
    const dueBadge=done?'<span class="badge green">مسدّد ✓</span>'
      :d.due?(dd<0?`<span class="badge red">تأخّر ${-dd} يوم</span>`:dd<=7?`<span class="badge amber">الاستحقاق ${dd===0?'اليوم':dd===1?'غداً':'بعد '+dd+' أيام'}</span>`:`<span class="badge navy">الاستحقاق ${fmtDate(d.due)}</span>`):'';
    return `<div class="row"><div class="grow">
    <div class="t">${d.dir==='mine'?'لي عند':'عليّ لـ'} ${esc(d.name)} ${dueBadge}</div>
    <div class="s">المبلغ ${fmt(d.amount,d.currency)}${equivText(d.amount,d.currency)?' ('+equivText(d.amount,d.currency)+')':''}${paid?' — سُدّد منه '+fmt(paid,d.currency)+' وبقي '+fmt(left,d.currency)+(equivText(left,d.currency)?' ('+equivText(left,d.currency)+')':''):''}<br>
    التاريخ ${fmtDate(d.date)}${d.duration?' — المدة '+esc(d.duration):''}${d.due&&!done?' — الاستحقاق '+fmtDate(d.due):''}${d.reason?'<br>السبب: '+esc(d.reason):''}</div>
    ${paid&&!done?`<div class="progress"><i style="width:${Math.min(100,paid/d.amount*100)}%"></i></div>`:''}
    ${(d.payments||[]).length?`<div class="s">الدفعات: ${d.payments.map(p=>fmt(p.amount,d.currency)+' ('+fmtDate(p.date)+')').join('، ')}</div>`:''}
    </div>
    <div style="display:flex;flex-direction:column;gap:6px">
    ${!done?`<button class="iconbtn" onclick="payForm('${d.id}')">💵 دفعة</button>`:''}
    <button class="iconbtn" onclick="debtForm('${d.id}')">✏️</button>
    <button class="iconbtn" onclick="delDebt('${d.id}')">🗑️</button></div></div>`;}).join('')
  :'<div class="empty">لا ديون مسجلة هنا.<br>اضغط «أضف ديناً» وسجّل أول واحد.</div>'}`;
}
function debtForm(id){
  const d=id?S.debts.find(x=>x.id===id):null;
  openSheet(`<h3>${d?'تعديل دين':'إضافة دين'}</h3>
  <label>الاتجاه</label><select id="f-dir">
    <option value="mine" ${d&&d.dir==='mine'?'selected':''}>لي — أنا الدائن (أعطيت)</option>
    <option value="theirs" ${d&&d.dir==='theirs'?'selected':''}>عليّ — أنا المدين (أخذت)</option></select>
  <label>اسم ${d&&d.dir==='theirs'?'الدائن':'المدين / الدائن'}</label>
  <input id="f-name" value="${d?esc(d.name):''}" placeholder="اسم الشخص">
  <div class="two"><div><label>المبلغ</label><input id="f-amount" type="number" inputmode="decimal" min="0" step="any" value="${d?d.amount:''}" oninput="updConv('f-amount','f-cur')"></div>
  <div><label>العملة</label><select id="f-cur" onchange="updConv('f-amount','f-cur')"><option value="SYP" ${!d||d.currency==='SYP'?'selected':''}>ليرة سورية</option><option value="USD" ${d&&d.currency==='USD'?'selected':''}>دولار $</option></select></div></div>
  <div id="conv-hint" class="convhint"></div>
  <div class="two"><div><label>تاريخ الدين</label><input id="f-date" type="date" value="${d?d.date:today()}"></div>
  <div><label>تاريخ الاستحقاق</label><input id="f-due" type="date" value="${d?d.due||'':''}"></div></div>
  <label>المدة</label><input id="f-duration" value="${d?esc(d.duration||''):''}" placeholder="مثلاً: شهر، أو حتى آخر السنة">
  <label>سبب الاستدانة</label><input id="f-reason" value="${d?esc(d.reason||''):''}" placeholder="مثلاً: أجرة بيت، علاج، شغل…">
  <div class="btnrow"><button class="btn ghost" onclick="closeSheet()">إلغاء</button>
  <button class="btn primary" onclick="saveDebt('${id||''}')">حفظ</button></div>`);
  updConv('f-amount','f-cur');
}
function saveDebt(id){
  const name=$('#f-name').value.trim(),amount=parseFloat($('#f-amount').value);
  if(!name){alert('اكتب اسم الدائن أو المدين.');return;}
  if(!(amount>0)){alert('اكتب مبلغاً صحيحاً أكبر من صفر.');return;}
  const data={dir:$('#f-dir').value,name,amount,currency:$('#f-cur').value,
    date:$('#f-date').value||today(),due:$('#f-due').value||'',duration:$('#f-duration').value.trim(),reason:$('#f-reason').value.trim()};
  if(id)Object.assign(S.debts.find(x=>x.id===id),data);
  else S.debts.push({id:uid(),payments:[],...data});
  save();closeSheet();render();
}
function delDebt(id){if(confirm('حذف هذا الدين ودفعاته نهائياً؟')){S.debts=S.debts.filter(x=>x.id!==id);save();render();}}
function payForm(id){
  const d=S.debts.find(x=>x.id===id);
  openSheet(`<h3>دفعة سداد — ${esc(d.name)}</h3>
  <p style="color:var(--muted);margin:0">المبلغ ${fmt(d.amount,d.currency)}، سُدّد ${fmt(debtPaid(d),d.currency)}، الباقي <b>${fmt(debtLeft(d),d.currency)}</b></p>
  <label>مبلغ الدفعة</label><input id="f-pay" type="number" inputmode="decimal" min="0" step="any" value="${debtLeft(d)}" oninput="updConv('f-pay',null,'${d.currency}')">
  <div id="conv-hint" class="convhint"></div>
  <label>التاريخ</label><input id="f-paydate" type="date" value="${today()}">
  <label>ملاحظة (اختياري)</label><input id="f-paynote">
  <div class="btnrow"><button class="btn ghost" onclick="closeSheet()">إلغاء</button>
  <button class="btn primary" onclick="savePay('${id}')">تسجيل الدفعة</button></div>
  ${(d.payments||[]).length?`<div class="sect">الدفعات السابقة</div>`+d.payments.map((p,i)=>`<div class="row"><div class="grow"><div class="t">${fmt(p.amount,d.currency)}</div><div class="s">${fmtDate(p.date)}${p.note?' — '+esc(p.note):''}</div></div>
  <button class="iconbtn" onclick="delPay('${id}',${i})">🗑️</button></div>`).join(''):''}`);
  updConv('f-pay',null,d.currency);
}
function savePay(id){
  const d=S.debts.find(x=>x.id===id),amount=parseFloat($('#f-pay').value);
  if(!(amount>0)){alert('اكتب مبلغ دفعة صحيحاً.');return;}
  d.payments=d.payments||[];
  d.payments.push({amount,date:$('#f-paydate').value||today(),note:$('#f-paynote').value.trim()});
  save();closeSheet();render();
}
function delPay(id,i){const d=S.debts.find(x=>x.id===id);d.payments.splice(i,1);save();payForm(id);}

/* ---------- صحة ودواء ---------- */
function viewHealth(){
  const log=S.medLog[healthDate]||{};
  const meds=S.meds.slice().sort((a,b)=>a.time<b.time?-1:1);
  const kinds=['ضغط','وزن','سكر'];
  const chart=k=>{
    const ms=S.measures.filter(m=>m.kind===k).slice().sort((a,b)=>a.date<b.date?-1:1).slice(-14);
    if(ms.length<2)return '';
    const vals=ms.map(m=>k==='ضغط'?+m.sys:+m.val),max=Math.max(...vals)*1.1,min=Math.min(...vals)*0.85;
    return `<div class="totals"><b>رسم ${k} — آخر ${ms.length} قياساً</b><div class="chart">${ms.map((m,i)=>{
      const v=vals[i],h=Math.max(6,(v-min)/(max-min||1)*78);
      return `<div class="col"><div>${k==='ضغط'?m.sys+'/'+m.dia:m.val}</div><div class="bar" style="height:${h}px"></div><div>${m.date.slice(5)}</div></div>`;}).join('')}</div></div>`;
  };
  return `${backBtn()}<h2 class="page">❤️ صحة ودواء</h2>
  <div class="sect">💊 أدويتي</div>
  <label style="margin-top:0">يوم التسجيل</label>
  <input type="date" value="${healthDate}" onchange="healthDate=this.value;render()" style="margin-bottom:10px">
  ${meds.length?meds.map(m=>`<div class="checkline ${log[m.id]?'done':''}">
    <div class="box" onclick="toggleMedDay('${m.id}')">${log[m.id]?'✓':''}</div>
    <div class="grow" onclick="toggleMedDay('${m.id}')"><b>${esc(m.name)}</b> <span style="color:var(--muted)">${esc(m.time)} ${esc(m.note||'')}</span></div>
    <span class="badge ${log[m.id]?'green':'amber'}">${log[m.id]?'أخذته':'لسّا'}</span>
    <button class="iconbtn" onclick="medForm('${m.id}')">✏️</button>
    <button class="iconbtn" onclick="delMed('${m.id}')">🗑️</button></div>`).join('')
  :'<div class="empty">لا أدوية مسجلة.</div>'}
  <button class="addbtn" onclick="medForm()">+ أضف دواءً</button>
  <p style="color:var(--muted);font-size:13.5px">هذه المواعيد للتذكير والتسجيل فقط، ولا تغيّر أي جرعة إلا بكلام طبيبك.</p>
  <div class="sect">📏 القياسات</div>
  <button class="addbtn" onclick="measureForm()">+ أضف قياساً (ضغط / وزن / سكر)</button>
  ${kinds.map(chart).join('')}
  ${S.measures.length?S.measures.slice().sort((a,b)=>a.date<b.date?1:-1).slice(0,30).map(m=>`<div class="row"><div class="grow">
    <div class="t">${esc(m.kind)}: ${m.kind==='ضغط'?esc(m.sys)+'/'+esc(m.dia):esc(m.val)+(m.kind==='وزن'?' كغ':'')}</div>
    <div class="s">${fmtDate(m.date)}${m.note?' — '+esc(m.note):''}</div></div>
    <button class="iconbtn" onclick="measureForm('${m.id}')">✏️</button>
    <button class="iconbtn" onclick="delMeasure('${m.id}')">🗑️</button></div>`).join('')
  :'<div class="empty">لا قياسات بعد.</div>'}
  <div class="sect">📝 ملاحظات صحية</div>
  <button class="addbtn" onclick="noteForm()">+ أضف ملاحظة</button>
  ${S.notes.length?S.notes.slice().sort((a,b)=>a.date<b.date?1:-1).map(n=>`<div class="row"><div class="grow">
    <div class="t" style="font-size:15.5px">${esc(n.text)}</div><div class="s">${fmtDate(n.date)}</div></div>
    <button class="iconbtn" onclick="noteForm('${n.id}')">✏️</button>
    <button class="iconbtn" onclick="delNote('${n.id}')">🗑️</button></div>`).join('')
  :'<div class="empty">لا ملاحظات بعد.</div>'}`;
}
function toggleMedDay(id){S.medLog[healthDate]=S.medLog[healthDate]||{};S.medLog[healthDate][id]=!S.medLog[healthDate][id];save();render();}
function medForm(id){
  const m=id?S.meds.find(x=>x.id===id):null;
  openSheet(`<h3>${m?'تعديل دواء':'إضافة دواء'}</h3>
  <label>اسم الدواء</label><input id="f-medname" value="${m?esc(m.name):''}" placeholder="مثلاً: لوزارتيك">
  <div class="two"><div><label>الوقت</label><input id="f-medtime" type="time" value="${m?m.time:'10:00'}"></div>
  <div><label>ملاحظة</label><input id="f-mednote" value="${m?esc(m.note||''):''}" placeholder="صباحاً / مساءً / بعد الأكل"></div></div>
  <div class="btnrow"><button class="btn ghost" onclick="closeSheet()">إلغاء</button>
  <button class="btn primary" onclick="saveMed('${id||''}')">حفظ</button></div>`);
}
function saveMed(id){
  const name=$('#f-medname').value.trim();if(!name){alert('اكتب اسم الدواء.');return;}
  const data={name,time:$('#f-medtime').value||'10:00',note:$('#f-mednote').value.trim()};
  if(id)Object.assign(S.meds.find(x=>x.id===id),data);else S.meds.push({id:uid(),...data});
  save();closeSheet();render();
}
function delMed(id){if(confirm('حذف هذا الدواء من القائمة؟')){S.meds=S.meds.filter(x=>x.id!==id);save();render();}}
function measureForm(id){
  const m=id?S.measures.find(x=>x.id===id):null;
  openSheet(`<h3>${m?'تعديل قياس':'إضافة قياس'}</h3>
  <label>النوع</label><select id="f-mkind" onchange="measureFields()">
    ${['ضغط','وزن','سكر'].map(k=>`<option ${m&&m.kind===k?'selected':''}>${k}</option>`).join('')}</select>
  <div id="mfields"></div>
  <label>التاريخ</label><input id="f-mdate" type="date" value="${m?m.date:today()}">
  <label>ملاحظة (اختياري)</label><input id="f-mnote" value="${m?esc(m.note||''):''}">
  <div class="btnrow"><button class="btn ghost" onclick="closeSheet()">إلغاء</button>
  <button class="btn primary" onclick="saveMeasure('${id||''}')">حفظ</button></div>`);
  measureFields(m);
}
function measureFields(m){
  const k=$('#f-mkind').value;
  $('#mfields').innerHTML=k==='ضغط'
    ?`<div class="two"><div><label>العالي (الانقباضي)</label><input id="f-sys" type="number" inputmode="numeric" value="${m?m.sys||'':''}" placeholder="120"></div>
      <div><label>الواطي (الانبساطي)</label><input id="f-dia" type="number" inputmode="numeric" value="${m?m.dia||'':''}" placeholder="80"></div></div>`
    :`<label>${k==='وزن'?'الوزن بالكيلوغرام':'السكر'}</label><input id="f-val" type="number" inputmode="decimal" step="any" value="${m?m.val||'':''}">`;
}
function saveMeasure(id){
  const kind=$('#f-mkind').value;
  const data={kind,date:$('#f-mdate').value||today(),note:$('#f-mnote').value.trim()};
  if(kind==='ضغط'){data.sys=parseFloat($('#f-sys').value);data.dia=parseFloat($('#f-dia').value);
    if(!(data.sys>0&&data.dia>0)){alert('اكتب قياس الضغط العالي والواطي.');return;}}
  else{data.val=parseFloat($('#f-val').value);if(!(data.val>0)){alert('اكتب قيمة القياس.');return;}}
  if(id)Object.assign(S.measures.find(x=>x.id===id),data);else S.measures.push({id:uid(),...data});
  save();closeSheet();render();
}
function delMeasure(id){if(confirm('حذف هذا القياس؟')){S.measures=S.measures.filter(x=>x.id!==id);save();render();}}
function noteForm(id){
  const n=id?S.notes.find(x=>x.id===id):null;
  openSheet(`<h3>${n?'تعديل ملاحظة':'ملاحظة صحية'}</h3>
  <label>الملاحظة</label><textarea id="f-notetext" rows="3" placeholder="مثلاً: راجعت الطبيب، أو وجع ظهر خفيف…">${n?esc(n.text):''}</textarea>
  <label>التاريخ</label><input id="f-notedate" type="date" value="${n?n.date:today()}">
  <div class="btnrow"><button class="btn ghost" onclick="closeSheet()">إلغاء</button>
  <button class="btn primary" onclick="saveNote('${id||''}')">حفظ</button></div>`);
}
function saveNote(id){
  const text=$('#f-notetext').value.trim();if(!text){alert('اكتب الملاحظة.');return;}
  const data={text,date:$('#f-notedate').value||today()};
  if(id)Object.assign(S.notes.find(x=>x.id===id),data);else S.notes.push({id:uid(),...data});
  save();closeSheet();render();
}
function delNote(id){if(confirm('حذف هذه الملاحظة؟')){S.notes=S.notes.filter(x=>x.id!==id);save();render();}}

/* ---------- النسخ الاحتياطي ---------- */
function viewBackup(){
  return `${backBtn()}<h2 class="page">💾 النسخ الاحتياطي والتصدير</h2>
  <div class="alert green">بياناتك محفوظة على هذا الهاتف فقط. اعمل نسخة احتياطية من وقت لوقت واحفظها بمكان آمن، حتى لا تضيع إذا تغيّر الهاتف.</div>
  <button class="addbtn" onclick="exportJSON()">⬇️ تنزيل نسخة احتياطية (ملف)</button>
  <label>استعادة نسخة احتياطية</label>
  <input type="file" accept=".json,application/json" onchange="importJSON(this)">
  <p style="color:var(--muted);font-size:13.5px">الاستعادة تستبدل البيانات الحالية ببيانات الملف.</p>
  <button class="addbtn" onclick="exportCSV()">⬇️ تصدير المدخول والمصروف (جدول CSV)</button>
  <div class="totals"><div class="line"><span>سجلات المدخول والمصروف</span><b>${S.tx.length}</b></div>
  <div class="line"><span>الديون</span><b>${S.debts.length}</b></div>
  <div class="line"><span>الأدوية</span><b>${S.meds.length}</b></div>
  <div class="line"><span>القياسات</span><b>${S.measures.length}</b></div></div>`;
}
function download(name,text,type){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([text],{type:type||'application/json'}));
  a.download=name;document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),2000);
}
function exportJSON(){download('yawmiyati-backup-'+today()+'.json',JSON.stringify(S,null,1));}
function importJSON(input){
  const f=input.files&&input.files[0];if(!f)return;
  f.text().then(t=>{
    let data;try{data=JSON.parse(t);}catch(e){alert('هذا الملف ليس نسخة احتياطية صحيحة.');return;}
    if(!data||!Array.isArray(data.tx)){alert('هذا الملف ليس نسخة احتياطية من يومياتي.');return;}
    if(!confirm('استعادة النسخة ستستبدل بياناتك الحالية. متأكد؟'))return;
    S=Object.assign(seed(),data);
    if(!S.usd||!(+S.usd.buy>0&&+S.usd.sell>0))S.usd=null;
    save();go('home');alert('تمت الاستعادة بنجاح ✓');
  });
}
function exportCSV(){
  const rows=[['النوع','القسم','المبلغ','العملة','التاريخ','ملاحظة']];
  S.tx.slice().sort((a,b)=>a.date<b.date?-1:1).forEach(t=>rows.push([t.type==='in'?'مدخول':'مصروف',t.cat,t.amount,CUR[t.currency]||t.currency,t.date,t.note||'']));
  const csv='﻿'+rows.map(r=>r.map(c=>'"'+String(c).replace(/"/g,'""')+'"').join(',')).join('\n');
  download('yawmiyati-'+today()+'.csv',csv,'text/csv;charset=utf-8');
}

/* ---------- النافذة ---------- */
function openSheet(html){$('#sheet').innerHTML=html;$('#modal').classList.add('open');}
function closeSheet(){$('#modal').classList.remove('open');}
$('#modal').addEventListener('click',e=>{if(e.target.id==='modal')closeSheet();});

render();
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
/* تحديث حي تلقائي عند كل فتح للتطبيق، وعند العودة إليه أو رجوع الاتصال */
if(navigator.onLine!==false)fetchUsd();
document.addEventListener('visibilitychange',()=>{
  if(document.visibilityState==='visible'&&navigator.onLine!==false&&Date.now()-usdLastTry>5*60*1000)fetchUsd();
});
window.addEventListener('online',()=>{if(Date.now()-usdLastTry>60*1000)fetchUsd();});
