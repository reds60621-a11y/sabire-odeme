'use strict';
const http = require('node:http');
const crypto = require('node:crypto');
const SITE='https://redsbayankuaforu.onrender.com/';
const REPO='https://api.github.com/repos/reds60621-a11y/sabire-odeme/contents/';
const AUTH_PATH='admin/auth-state.json', AUTH_BRANCH='admin-settings';
const AUTH_KEY=Buffer.from(process.env.AUTH_STATE_KEY||'','hex');
const PASSWORD=process.env.ADMIN_PASSWORD||'';
const TOKEN=process.env.GITHUB_TOKEN||'';
const ORIGIN='https://reds-yonetim.onrender.com';
const ready=PASSWORD.length>=14 && TOKEN.length>=20 && AUTH_KEY.length===32;
const salt=crypto.randomBytes(32);
const passwordHash=ready?crypto.scryptSync(PASSWORD,salt,64):null;
const sessions=new Map();
let failures=[];
const SESSION_AGE=30*60*1000;
const esc=s=>String(s).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const unesc=s=>s.replace(/&(amp|lt|gt|quot|#39);/g,(_,k)=>({'amp':'&','lt':'<','gt':'>','quot':'"','#39':"'"}[k]));
const normalized=s=>String(s).replace(/\s+/g,'').toUpperCase();
function ibanValid(v){if(!/^TR\d{24}$/.test(v))return false;return BigInt(v.slice(4)+'2927'+v.slice(2,4))%97n===1n;}
const specs={
 bank:/<div class="bank">([^<]*)<\/div>/g,
 holder:/<div class="holder">([^<]*)<\/div>/g,
 iban:/<div class="iban">([^<]*)<\/div>/g,
 copy:/onclick="copyIban\('([A-Z0-9]+)'\)"/g,
 brand:/<div class="brand">([^<]*)<\/div>/g,
 subtitle:/<div class="brand-sub">([^<]*)<\/div>/g,
 heading:/<h1>([^<]*)<\/h1>/g
};
const igPattern=/<a class="insta" href="([^"]+)" target="_blank" rel="noopener">([^<]*)<\/a>/g;
const waPattern=/<a(?: class="whatsapp")? href="([^"]+)" target="_blank" rel="noopener">([^<]*)<\/a>/g;
const googlePattern=/<a class="google-review" href="([^"]+)" target="_blank" rel="noopener noreferrer"><span class="star" aria-hidden="true">★<\/span>\s*([^<]*)<\/a>/g;
const accountRegion=/(<section class="content">\s*)([\s\S]*?)(<h2 class="connect-title">)/;
const actionsRegion=/(<div class="actions">\s*)([\s\S]*?)(<\/div>)/;
function extract(html){
 const d={};const arrays={};
 for(const [key,rx] of Object.entries(specs)){const m=[...html.matchAll(rx)].map(v=>unesc(v[1]));if(['bank','holder','iban','copy'].includes(key))arrays[key]=m;else {if(m.length!==1)throw Error('Sayfa yapısı değişmiş. Güvenlik için kayıt durduruldu.');d[key]=m[0];}}
 const n=arrays.bank.length;if(n<1||n>12||Object.values(arrays).some(v=>v.length!==n))throw Error('Hesap yapısı geçersiz.');
 const region=html.match(accountRegion),social=html.match(actionsRegion);if(!region||!social)throw Error('Sayfa yapısı geçersiz.');
 d.accounts=arrays.bank.map((bank,i)=>{const iban=arrays.iban[i];if(normalized(iban)!==arrays.copy[i])throw Error('Mevcut IBAN ve kopyalama verisi eşleşmiyor.');return {bank,holder:arrays.holder[i],iban};});
 const readLinks=rx=>[...social[2].matchAll(rx)].map(m=>({label:unesc(m[2]).trim(),url:unesc(m[1])}));
 d.instagrams=readLinks(igPattern);d.whatsapps=readLinks(waPattern);d.googles=readLinks(googlePattern);
 if([d.instagrams,d.whatsapps,d.googles].some(a=>a.length>12)||social[2].replace(igPattern,'').replace(waPattern,'').replace(googlePattern,'').trim())throw Error('Bağlantı yapısı değişmiş.');
 return d;
}
const allowed={whatsapp:['wa.me','api.whatsapp.com','www.whatsapp.com'],instagram:['instagram.com','www.instagram.com'],google:['share.google','g.page','maps.app.goo.gl','www.google.com','google.com','maps.google.com','search.google.com']};
function checkedText(value,max,label){const v=String(value||'').trim();if(!v||v.length>max||/[\u0000-\u001f]/.test(v))throw Error(label+' alanını kontrol edin.');return v;}
function checkedUrl(value,k){const v=String(value||'').trim();let u;try{u=new URL(v);}catch{throw Error(k+' bağlantısını kontrol edin.');}if(v.length>1000||u.protocol!=='https:'||u.username||u.password||u.port||!allowed[k].includes(u.hostname))throw Error(k+' için resmi HTTPS bağlantısı girin.');return v;}
function validate(form,old){
 const d={};const banks=form.getAll('bank'),holders=form.getAll('holder'),ibans=form.getAll('iban');if(banks.length<1||banks.length>12||holders.length!==banks.length||ibans.length!==banks.length)throw Error('En az 1, en fazla 12 banka hesabı girin.');
 const existing=new Set(old.accounts.map(a=>normalized(a.iban)));
 d.accounts=banks.map((bank,i)=>{const v=normalized(ibans[i]);if(!/^TR\d{24}$/.test(v)||(!existing.has(v)&&!ibanValid(v)))throw Error((i+1)+'. IBAN geçerli bir Türkiye IBAN numarası olmalı.');return {bank:checkedText(bank,80,'Banka'),holder:checkedText(holders[i],80,'Alıcı'),iban:v.match(/.{1,4}/g).join(' ')};});
 if(new Set(d.accounts.map(a=>normalized(a.iban))).size!==d.accounts.length)throw Error('Aynı IBAN birden fazla eklenemez.');
 const labels=form.getAll('instaLabel'),urls=form.getAll('instaUrl');if(labels.length>12||labels.length!==urls.length)throw Error('En fazla 12 Instagram bağlantısı ekleyin.');
 d.instagrams=labels.map((label,i)=>({label:checkedText(label,60,'Instagram adı'),url:checkedUrl(urls[i],'instagram')}));
 for(const [key,kind] of [['whatsapps','whatsapp'],['googles','google']]){const ls=form.getAll(kind+'Label'),us=form.getAll(kind+'Url');if(ls.length>12||ls.length!==us.length)throw Error('En fazla 12 bağlantı ekleyin.');d[key]=ls.map((label,i)=>({label:checkedText(label,60,'Buton adı'),url:checkedUrl(us[i],kind)}));}
 for(const k of ['brand','subtitle','heading'])d[k]=checkedText(form.get(k),60,'Başlık');
 return d;
}
function modify(html,d){
 extract(html);
 const accounts=d.accounts.map(a=>'<div class="account'+(/garanti/i.test(a.bank)?' garanti':'')+'">\n<div class="bank">'+esc(a.bank)+'</div><div class="holder">'+esc(a.holder)+'</div>\n<div class="label">IBAN</div><div class="iban">'+esc(a.iban)+'</div>\n<button type="button" onclick="copyIban(\''+normalized(a.iban)+'\')"><span class="copy-icon" aria-hidden="true"></span> IBAN&#39;ı Kopyala</button>\n</div>\n').join('');
 html=html.replace(accountRegion,(_,start,old,end)=>start+accounts+end);
 const instagram=d.instagrams.map(a=>'<a class="insta" href="'+esc(a.url)+'" target="_blank" rel="noopener">'+esc(a.label)+'</a>\n').join('');
 const whatsapp=d.whatsapps.map(a=>'<a class="whatsapp" href="'+esc(a.url)+'" target="_blank" rel="noopener">'+esc(a.label)+'</a>\n').join('');
 const google=d.googles.map(a=>'<a class="google-review" href="'+esc(a.url)+'" target="_blank" rel="noopener noreferrer"><span class="star" aria-hidden="true">★</span> '+esc(a.label)+'</a>\n').join('');
 html=html.replace(actionsRegion,(_,start,old,end)=>start+whatsapp+instagram+google+end);
 for(const k of ['brand','subtitle','heading'])html=html.replace(specs[k],(whole,val)=>{const pos=['whatsapp','google'].includes(k)?whole.indexOf('href="')+6:whole.indexOf('>')+1;return whole.slice(0,pos)+esc(d[k])+whole.slice(pos+val.length);});
 const out=extract(html);for(const k of Object.keys(d))if(JSON.stringify(out[k])!==JSON.stringify(d[k]))throw Error('Güvenlik doğrulaması başarısız.');return html;
}
async function api(method,body,path='index.html',ref='main'){
 const r=await fetch(REPO+path+(method==='GET'?'?ref='+encodeURIComponent(ref):''),{method,headers:{'Accept':'application/vnd.github+json','Authorization':'Bearer '+TOKEN,'X-GitHub-Api-Version':'2022-11-28','User-Agent':'Reds-Admin','Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(15000),redirect:'error'});
 if(!r.ok){const error=new Error(r.status===409||r.status===422?'Sayfa başka bir yerde değişti. Yenileyip tekrar deneyin.':'GitHub bağlantısı başarısız. Erişim anahtarı ve izinlerini kontrol edin.');error.status=r.status;throw error;}return r.json();
}
async function readSite(){const r=await api('GET');if(r.encoding!=='base64'||!r.sha||!r.content)throw Error('Sayfa okunamadı.');return {html:Buffer.from(r.content,'base64').toString('utf8'),sha:r.sha};}
const aad=Buffer.from('reds-admin-password-v1');
function encryptAuth(password){const salt=crypto.randomBytes(32);const hash=crypto.scryptSync(password,salt,64);const iv=crypto.randomBytes(12);const cipher=crypto.createCipheriv('aes-256-gcm',AUTH_KEY,iv);cipher.setAAD(aad);const data=Buffer.concat([cipher.update(Buffer.concat([salt,hash])),cipher.final()]);return {version:1,iv:iv.toString('hex'),tag:cipher.getAuthTag().toString('hex'),data:data.toString('hex')};}
function decryptAuth(rec){if(rec.version!==1)throw Error('Şifre kaydı sürümü geçersiz.');if(rec.initial===true&&Object.keys(rec).length===2)return {salt,hash:passwordHash};const iv=Buffer.from(rec.iv||'','hex'),tag=Buffer.from(rec.tag||'','hex'),data=Buffer.from(rec.data||'','hex');if(iv.length!==12||tag.length!==16||data.length!==96)throw Error('Şifre kaydı bozuk.');const decipher=crypto.createDecipheriv('aes-256-gcm',AUTH_KEY,iv);decipher.setAAD(aad);decipher.setAuthTag(tag);const raw=Buffer.concat([decipher.update(data),decipher.final()]);return {salt:raw.subarray(0,32),hash:raw.subarray(32)};}
async function readAuth(){const r=await api('GET',undefined,AUTH_PATH,AUTH_BRANCH);if(r.encoding!=='base64'||!r.sha||!r.content)throw Error('Şifre kaydı okunamadı.');return {...decryptAuth(JSON.parse(Buffer.from(r.content,'base64').toString('utf8'))),sha:r.sha};}
function matchesPassword(value,auth){return typeof value==='string'&&value.length<=256&&crypto.timingSafeEqual(crypto.scryptSync(value,auth.salt,64),auth.hash);}
async function writeAuth(password,sha){const rec=JSON.stringify(encryptAuth(password))+'\n';await api('PUT',{message:'Change encrypted administrator password',content:Buffer.from(rec).toString('base64'),sha,branch:AUTH_BRANCH},AUTH_PATH,AUTH_BRANCH);}
const clientScript=`(()=>{function bind(root){root.querySelectorAll('[data-remove]').forEach(b=>b.onclick=()=>{const card=b.closest('[data-card]');if(card.parentNode.id==='accounts'&&card.parentNode.children.length<=1){alert('En az bir banka hesabı kalmalı.');return;}card.remove();});}
for(const btn of document.querySelectorAll('[data-add]'))btn.onclick=()=>{const type=btn.dataset.add;const list=document.getElementById(type);if(list.children.length>=12){alert('En fazla 12 kayıt ekleyebilirsiniz.');return;}const item=document.getElementById(type+'-template').content.cloneNode(true);list.appendChild(item);bind(list);list.lastElementChild.querySelector('input').focus();};bind(document);})();`;
const scriptHash=crypto.createHash('sha256').update(clientScript).digest('base64');
const style=`
*{box-sizing:border-box}body{font-family:system-ui,Arial,sans-serif;background:#f6f0ed;color:#33232a;margin:0;padding:24px 14px}main{max-width:720px;margin:auto}header{border-radius:20px;padding:25px;background:linear-gradient(120deg,#351d2c,#732e45);color:white;margin-bottom:18px}header small{letter-spacing:2px;color:#f2d7b4;font-weight:700}h1{margin:7px 0 3px;font-size:27px}h2{font-size:18px;margin:0 0 14px}p{line-height:1.5}section,.panel{border:1px solid #e7d9d4;background:#fff;border-radius:15px;padding:18px;margin-bottom:14px}label{display:block;font-size:13px;font-weight:650;margin:12px 0 5px}input:not([type=checkbox]){width:100%;font:inherit;border:1px solid #dacdc9;border-radius:9px;padding:11px;background:#fff;color:#32222a}input:focus{outline:2px solid #9d654f}button,.link{display:inline-block;text-decoration:none;background:#6f263d;color:white;border:0;border-radius:10px;padding:13px 18px;font-size:15px;font-weight:700;cursor:pointer}.secondary{background:#eee2e5;color:#6f263d}.notice{background:#fffae8;border:1px solid #e7cc91;border-radius:12px;padding:12px;margin-bottom:16px}.success{background:#edf7ed;border-color:#a8ceb0}.muted{color:#74636a;font-size:13px}.check{display:flex;align-items:flex-start;gap:10px;line-height:1.5;font-size:14px}.check input{margin-top:4px;flex:none}.row{display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap}.row form{margin:0}footer{font-size:12px;color:#796d73;margin-top:15px}button.full{width:100%}.add{width:100%;background:#f2e9ed;color:#6f263d;border:1px dashed #b98498;margin-bottom:15px}.remove{background:#fbebeb;color:#9a253b;font-size:12px;padding:7px 10px}.cardhead{display:flex;align-items:center;justify-content:space-between;gap:12px}.cardhead h2{margin:0}.sectionTitle{font-size:17px;margin:24px 0 12px}.passwordbox{margin-top:22px}.passwordbox label{margin-top:10px}a{color:#6f263d}@media(max-width:430px){body{padding:14px 10px}header{padding:19px}section,.panel{padding:14px}}
`;
function page(body){return '<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>REDS | Yönetici Paneli</title><style>'+style+'</style></head><body><main><header><small>REDS BAYAN KUAFÖRÜ</small><h1>Yönetici Paneli</h1><div>Ödeme ve iletişim sayfası</div></header>'+body+'<script>'+clientScript+'</script></main></body></html>';}
function send(res,status,body){res.writeHead(status,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'same-origin','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; script-src 'sha256-"+scriptHash+"'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",'Permissions-Policy':'camera=(), microphone=(), geolocation=()','Strict-Transport-Security':'max-age=31536000'});res.end(page(body));}
function sameOrigin(req){
 const origin=req.headers.origin; const site=req.headers['sec-fetch-site'];
 if(site&&site!=='same-origin')return false;
 if(origin!==undefined)return origin===ORIGIN;
 try{return typeof req.headers.referer==='string'&&new URL(req.headers.referer).origin===ORIGIN;}catch{return false;}
}
function redirect(res,location){res.writeHead(303,{Location:location,'Cache-Control':'no-store'});res.end();}
function cookie(req){return (req.headers.cookie||'').split(';').map(s=>s.trim()).find(v=>v.startsWith('__Host-reds='))?.slice(12)||'';}
function session(req){const s=sessions.get(cookie(req));return s&&s.expires>Date.now()?s:null;}
function prune(){for(const [k,v] of sessions)if(v.expires<=Date.now())sessions.delete(k);}
function login(res,msg='',status=200){send(res,status,(msg?'<div class="notice">'+esc(msg)+'</div>':'')+'<section><h2>Yönetici girişi</h2><p class="muted">Yalnızca yetkili kullanıcılar değişiklik yapabilir.</p><form method="post" action="/login"><label for="pw">Yönetici şifresi</label><input id="pw" name="password" type="password" autocomplete="current-password" required maxlength="256"><br><br><button class="full">Giriş yap</button></form></section><a href="'+SITE+'">Ödeme sayfasına dön</a>');}
function field(label,name,value,type='text'){return '<label>'+label+'<input name="'+name+'" type="'+type+'" value="'+esc(value)+'" required maxlength="'+(type==='url'?1000:80)+'"></label>';}
function accountCard(a={bank:'',holder:'',iban:''}){return '<section data-card><div class="cardhead"><h2>Banka hesabı</h2><button type="button" class="remove" data-remove>Kaldır</button></div>'+field('Banka adı','bank',a.bank)+field('Alıcı adı','holder',a.holder)+field('IBAN','iban',a.iban)+'</section>';}
function instagramCard(a={label:'Instagram',url:''}){return '<section data-card><div class="cardhead"><h2>Instagram</h2><button type="button" class="remove" data-remove>Kaldır</button></div>'+field('Buton adı','instaLabel',a.label)+field('Instagram bağlantısı','instaUrl',a.url,'url')+'</section>';}
function otherCard(kind,a){const title=kind==='whatsapp'?'WhatsApp':'Google yorum';a=a||{label:kind==='whatsapp'?'WhatsApp':"Google’da Bizi Değerlendirin",url:''};return '<section data-card><div class="cardhead"><h2>'+title+'</h2><button type="button" class="remove" data-remove>Kaldır</button></div>'+field('Buton adı',kind+'Label',a.label)+field('Bağlantı',kind+'Url',a.url,'url')+'</section>';}
function panel(res,s,d,sha,message='',status=200,success=false){
 let body='<div class="row"><a href="'+SITE+'" target="_blank" rel="noopener">Ödeme sitesini aç</a><form method="post" action="/logout"><input type="hidden" name="csrf" value="'+s.csrf+'"><button class="secondary">Çıkış yap</button></form></div><br>';
 if(message)body+='<div class="notice '+(success?'success':'')+'">'+esc(message)+'</div>';
 body+='<form method="post" action="/save"><input type="hidden" name="csrf" value="'+s.csrf+'"><input type="hidden" name="sha" value="'+esc(sha)+'">';
 body+='<h2 class="sectionTitle">Banka hesapları</h2><div id="accounts">'+d.accounts.map(accountCard).join('')+'</div><button type="button" class="add" data-add="accounts">+ Banka hesabı ekle</button>';
 body+='<h2 class="sectionTitle">Instagram hesapları</h2><div id="instagrams">'+d.instagrams.map(instagramCard).join('')+'</div><button type="button" class="add" data-add="instagrams">+ Instagram hesabı ekle</button>';
 body+='<h2 class="sectionTitle">Diğer bağlantılar</h2><div id="whatsapps">'+d.whatsapps.map(a=>otherCard('whatsapp',a)).join('')+'</div><button type="button" class="add" data-add="whatsapps">+ WhatsApp bağlantısı ekle</button><div id="googles">'+d.googles.map(a=>otherCard('google',a)).join('')+'</div><button type="button" class="add" data-add="googles">+ Google yorum bağlantısı ekle</button>';
 body+='<section><h2>Sayfa başlıkları</h2>'+field('İşletme adı','brand',d.brand)+field('Alt başlık','subtitle',d.subtitle)+field('Ödeme sayfası başlığı','heading',d.heading)+'</section>';
 body+='<section><h2>Değişiklikleri yayınla</h2><label class="check"><input type="checkbox" required name="confirm" value="yes"> Alıcı adlarını, IBAN numaralarını ve bağlantıları kontrol ettim. Yayınlanmasını onaylıyorum.</label><button class="full">Kaydet ve yayınla</button><p class="muted">İki ödeme adresi de GitHub üzerinden otomatik güncellenir.</p></section></form>';
 body+='<template id="accounts-template">'+accountCard()+'</template><template id="instagrams-template">'+instagramCard()+'</template><template id="whatsapps-template">'+otherCard('whatsapp')+'</template><template id="googles-template">'+otherCard('google')+'</template>';
 body+='<section class="passwordbox"><h2>Yönetici şifresini değiştir</h2><form method="post" action="/password"><input type="hidden" name="csrf" value="'+s.csrf+'"><label>Mevcut şifre<input type="password" name="current" autocomplete="current-password" required maxlength="256"></label><label>Yeni şifre<input type="password" name="new" autocomplete="new-password" required minlength="14" maxlength="256"></label><label>Yeni şifre tekrar<input type="password" name="repeat" autocomplete="new-password" required minlength="14" maxlength="256"></label><p class="muted">En az 14 karakter. Değişiklikten sonra yeniden giriş yapmanız gerekir.</p><button class="full">Şifreyi değiştir</button></form></section><footer>QR kodu aynı kalır. Panel oturumu 30 dakika sonra sona erer.</footer>';
 send(res,status,body);
}
async function form(req){if(!/^application\/x-www-form-urlencoded(?:;|$)/i.test(req.headers['content-type']||''))throw Error('Geçersiz istek.');let chunks=[],n=0;for await(const chunk of req){n+=chunk.length;if(n>64000)throw Error('Form çok büyük.');chunks.push(chunk);}return new URLSearchParams(Buffer.concat(chunks).toString('utf8'));}
const app=http.createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,'http://localhost').pathname;
  if(path==='/healthz'&&req.method==='GET'){res.writeHead(200,{'Content-Type':'text/plain'});res.end('OK');return;}
  if(!ready){send(res,503,'<section><h2>Kurulum bekleniyor</h2><p>Yönetici paneli henüz etkin değil. Render ayarlarında yönetici şifresi ve GitHub erişim anahtarı tanımlanmalıdır.</p><p class="muted">Müşterilerin ödeme sayfası çalışmaya devam eder.</p><a href="'+SITE+'">Ödeme sayfasına dön</a></section>');return;}
  prune();
  if(req.method==='POST'&&!sameOrigin(req)){send(res,403,'<div class="notice">Geçersiz istek kaynağı.</div>');return;}
  if(path==='/login'&&req.method==='POST'){
   failures=failures.filter(t=>Date.now()-t<600000);if(failures.length>=10){login(res,'Çok fazla hatalı deneme. 10 dakika sonra tekrar deneyin.',429);return;}
   const data=await form(req);const value=data.get('password')||'';if(value.length>256){login(res,'Hatalı şifre.',401);return;}
   const auth=await readAuth();if(!matchesPassword(value,auth)){failures.push(Date.now());login(res,'Hatalı şifre.',401);return;}
   failures=[];sessions.delete(cookie(req));if(sessions.size>=100)sessions.delete(sessions.keys().next().value);
   const id=crypto.randomBytes(32).toString('hex');sessions.set(id,{csrf:crypto.randomBytes(32).toString('hex'),expires:Date.now()+SESSION_AGE});
   res.setHeader('Set-Cookie','__Host-reds='+id+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=1800');redirect(res,'/');return;
  }
  const s=session(req);if(!s){login(res,'',req.method==='GET'?200:401);return;}
  if(path==='/logout'&&req.method==='POST'){const data=await form(req);if(data.get('csrf')!==s.csrf){send(res,403,'Geçersiz istek.');return;}sessions.delete(cookie(req));res.setHeader('Set-Cookie','__Host-reds=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0');redirect(res,'/');return;}
  if(path==='/'&&req.method==='GET'){const site=await readSite();panel(res,s,extract(site.html),site.sha);return;}
  if(path==='/password'&&req.method==='POST'){
   const data=await form(req);if(data.get('csrf')!==s.csrf){send(res,403,'Geçersiz istek.');return;}
   const site=await readSite(),old=extract(site.html),auth=await readAuth();const current=data.get('current')||'',next=data.get('new')||'';
   if(!matchesPassword(current,auth)){sessions.delete(cookie(req));login(res,'Mevcut şifre hatalı. Yeniden giriş yapın.',401);return;}
   if(next.length<14||next.length>256||next!==data.get('repeat')||next===current||!/[a-zA-Z]/.test(next)||!/[0-9]/.test(next)){panel(res,s,old,site.sha,'Yeni şifre en az 14 karakter, harf ve rakam içermeli; iki giriş aynı ve eski şifreden farklı olmalı.',400);return;}
   await writeAuth(next,auth.sha);sessions.clear();failures=[];res.setHeader('Set-Cookie','__Host-reds=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0');login(res,'Şifreniz değiştirildi. Yeni şifreyle giriş yapın.');return;
  }
  if(path==='/save'&&req.method==='POST'){
   const data=await form(req);if(data.get('csrf')!==s.csrf){send(res,403,'Geçersiz istek.');return;}
   const site=await readSite(),old=extract(site.html);if(data.get('sha')!==site.sha){panel(res,s,old,site.sha,'Sayfa başka bir yerde değişti. Güncel değerleri kontrol edip tekrar kaydedin.',409);return;}
   if(data.get('confirm')!=='yes'){panel(res,s,old,site.sha,'Yayınlama onayı gereklidir.',400);return;}
   let val;try{val=validate(data,old);}catch(e){panel(res,s,old,site.sha,e.message,400);return;}
   const updated=modify(site.html,val);if(JSON.stringify(old.accounts)===JSON.stringify(val.accounts)&&JSON.stringify(old.instagrams)===JSON.stringify(val.instagrams)&&JSON.stringify(old.whatsapps)===JSON.stringify(val.whatsapps)&&JSON.stringify(old.googles)===JSON.stringify(val.googles)&&['brand','subtitle','heading'].every(k=>old[k]===val[k])){panel(res,s,old,site.sha,'Değişiklik bulunamadı.');return;}
   const saved=await api('PUT',{message:'Update Reds payment details from admin panel',content:Buffer.from(updated).toString('base64'),sha:site.sha,branch:'main'});
   panel(res,s,val,saved.content.sha,'Kaydedildi. Render yeni sürümü yayınlıyor; ödeme sayfasını biraz sonra kontrol edin.',200,true);return;
  }
  send(res,404,'Sayfa bulunamadı.');
 }catch(e){if(!res.headersSent)send(res,500,'<div class="notice">İşlem tamamlanamadı. Güvenliğiniz için değişiklik durduruldu. GitHub erişim anahtarını ve bağlantıyı kontrol edip tekrar deneyin.</div><a href="/">Panele dön</a>');else res.end();}
});
app.requestTimeout=20000;app.headersTimeout=10000;
if(require.main===module)app.listen(Number(process.env.PORT||10000),'0.0.0.0');
module.exports={extract,validate,modify,ibanValid,encryptAuth,decryptAuth,app};
