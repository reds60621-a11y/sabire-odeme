'use strict';
const http = require('node:http');
const crypto = require('node:crypto');
const SITE='https://redsbayankuaforu.onrender.com/';
const REPO='https://api.github.com/repos/reds60621-a11y/sabire-odeme/contents/index.html';
const PASSWORD=process.env.ADMIN_PASSWORD||'';
const TOKEN=process.env.GITHUB_TOKEN||'';
const ORIGIN='https://reds-yonetim.onrender.com';
const ready=PASSWORD.length>=14 && TOKEN.length>=20;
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
 whatsapp:/<a href="([^"]+)" target="_blank" rel="noopener">WhatsApp<\/a>/g,
 instagram:/<a class="insta" href="([^"]+)"/g,
 google:/<a class="google-review" href="([^"]+)"/g,
 brand:/<div class="brand">([^<]*)<\/div>/g,
 subtitle:/<div class="brand-sub">([^<]*)<\/div>/g,
 heading:/<h1>([^<]*)<\/h1>/g
};
function extract(html){
 const d={};for(const [key,rx] of Object.entries(specs)){const m=[...html.matchAll(rx)];const count=['bank','holder','iban','copy'].includes(key)?2:1;if(m.length!==count)throw Error('Sayfa yapısı değişmiş. Güvenlik için kayıt durduruldu.');m.forEach((v,i)=>{d[count===2?key+i:key]=unesc(v[1]);});}
 for(let i=0;i<2;i++)if(normalized(d['iban'+i])!==d['copy'+i])throw Error('Mevcut IBAN ve kopyalama verisi eşleşmiyor.');
 return d;
}
const allowed={whatsapp:['wa.me','api.whatsapp.com','www.whatsapp.com'],instagram:['instagram.com','www.instagram.com'],google:['share.google','g.page','maps.app.goo.gl','www.google.com','google.com','maps.google.com','search.google.com']};
function validate(form, old){
 const d={};
 for(let i=0;i<2;i++){
   for(const k of ['bank','holder']){const key=k+i;d[key]=(form.get(key)||'').trim();if(!d[key]||d[key].length>80||/[\u0000-\u001f]/.test(d[key]))throw Error('Banka ve alıcı adlarını kontrol edin.');}
   const key='iban'+i,v=normalized(form.get(key)||'');if(!/^TR\d{24}$/.test(v)||(v!==normalized(old[key])&&!ibanValid(v)))throw Error((i+1)+'. IBAN geçerli bir Türkiye IBAN numarası olmalı.');d[key]=v.match(/.{1,4}/g).join(' ');d['copy'+i]=v;
 }
 for(const k of ['whatsapp','instagram','google']){
   const value=(form.get(k)||'').trim();let u;try{u=new URL(value);}catch{throw Error(k+' bağlantısını kontrol edin.');}
   if(value.length>1000||u.protocol!=='https:'||u.username||u.password||u.port||!allowed[k].includes(u.hostname))throw Error(k+' için resmi HTTPS bağlantısı girin.');
   d[k]=value;
 }
 for(const k of ['brand','subtitle','heading']){d[k]=(form.get(k)||'').trim();if(!d[k]||d[k].length>60||/[\u0000-\u001f]/.test(d[k]))throw Error('Başlıkları kontrol edin.');}
 return d;
}
function modify(html,d){extract(html);for(const [key,rx] of Object.entries(specs)){let i=0;const multiple=['bank','holder','iban','copy'].includes(key);html=html.replace(rx,(whole,val)=>{const pos=key==='copy'?whole.indexOf("copyIban('")+10:['whatsapp','instagram','google'].includes(key)?whole.indexOf('href=\"')+6:whole.indexOf('>')+1;return whole.slice(0,pos)+esc(d[multiple?key+i++:key])+whole.slice(pos+val.length);});}const out=extract(html);for(const k of Object.keys(d))if(out[k]!==d[k])throw Error('Güvenlik doğrulaması başarısız.');return html;}
async function api(method,body){
 const r=await fetch(REPO+(method==='GET'?'?ref=main':''),{method,headers:{'Accept':'application/vnd.github+json','Authorization':'Bearer '+TOKEN,'X-GitHub-Api-Version':'2022-11-28','User-Agent':'Reds-Admin','Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(15000),redirect:'error'});
 if(!r.ok){const error=new Error(r.status===409||r.status===422?'Sayfa başka bir yerde değişti. Yenileyip tekrar deneyin.':'GitHub bağlantısı başarısız. Erişim anahtarı ve izinlerini kontrol edin.');error.status=r.status;throw error;}return r.json();
}
async function readSite(){const r=await api('GET');if(r.encoding!=='base64'||!r.sha||!r.content)throw Error('Sayfa okunamadı.');return {html:Buffer.from(r.content,'base64').toString('utf8'),sha:r.sha};}
const style=`
*{box-sizing:border-box}body{font-family:system-ui,Arial,sans-serif;background:#f6f0ed;color:#33232a;margin:0;padding:24px 14px}main{max-width:720px;margin:auto}header{border-radius:20px;padding:25px;background:linear-gradient(120deg,#351d2c,#732e45);color:white;margin-bottom:18px}header small{letter-spacing:2px;color:#f2d7b4;font-weight:700}h1{margin:7px 0 3px;font-size:27px}h2{font-size:18px;margin:0 0 14px}p{line-height:1.5}section,.panel{border:1px solid #e7d9d4;background:#fff;border-radius:15px;padding:18px;margin-bottom:14px}label{display:block;font-size:13px;font-weight:650;margin:12px 0 5px}input:not([type=checkbox]){width:100%;font:inherit;border:1px solid #dacdc9;border-radius:9px;padding:11px;background:#fff;color:#32222a}input:focus{outline:2px solid #9d654f}button,.link{display:inline-block;text-decoration:none;background:#6f263d;color:white;border:0;border-radius:10px;padding:13px 18px;font-size:15px;font-weight:700;cursor:pointer}.secondary{background:#eee2e5;color:#6f263d}.notice{background:#fffae8;border:1px solid #e7cc91;border-radius:12px;padding:12px;margin-bottom:16px}.success{background:#edf7ed;border-color:#a8ceb0}.muted{color:#74636a;font-size:13px}.check{display:flex;align-items:flex-start;gap:10px;line-height:1.5;font-size:14px}.check input{margin-top:4px;flex:none}.row{display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap}.row form{margin:0}footer{font-size:12px;color:#796d73;margin-top:15px}button.full{width:100%}a{color:#6f263d}@media(max-width:430px){body{padding:14px 10px}header{padding:19px}section,.panel{padding:14px}}
`;
function page(body){return '<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>REDS | Yönetici Paneli</title><style>'+style+'</style></head><body><main><header><small>REDS BAYAN KUAFÖRÜ</small><h1>Yönetici Paneli</h1><div>Ödeme ve iletişim sayfası</div></header>'+body+'</main></body></html>';}
function send(res,status,body){res.writeHead(status,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'same-origin','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",'Permissions-Policy':'camera=(), microphone=(), geolocation=()','Strict-Transport-Security':'max-age=31536000'});res.end(page(body));}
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
function field(label,name,value,type='text'){return '<label for="'+name+'">'+label+'</label><input id="'+name+'" name="'+name+'" type="'+type+'" value="'+esc(value)+'" required maxlength="'+(type==='url'?1000:80)+'">';}
function panel(res,s,d,sha,message='',status=200,success=false){
 let body='<div class="row"><a href="'+SITE+'" target="_blank" rel="noopener">Ödeme sitesini aç</a><form method="post" action="/logout"><input type="hidden" name="csrf" value="'+s.csrf+'"><button class="secondary">Çıkış yap</button></form></div><br>';
 if(message)body+='<div class="notice '+(success?'success':'')+'">'+esc(message)+'</div>';
 body+='<form method="post" action="/save"><input type="hidden" name="csrf" value="'+s.csrf+'"><input type="hidden" name="sha" value="'+esc(sha)+'">';
 for(let i=0;i<2;i++)body+='<section><h2>Banka hesabı '+(i+1)+'</h2>'+field('Banka adı','bank'+i,d['bank'+i])+field('Alıcı adı','holder'+i,d['holder'+i])+field('IBAN','iban'+i,d['iban'+i])+'</section>';
 body+='<section><h2>İletişim ve değerlendirme</h2>'+field('WhatsApp bağlantısı','whatsapp',d.whatsapp,'url')+field('Instagram bağlantısı','instagram',d.instagram,'url')+field('Google değerlendirme bağlantısı','google',d.google,'url')+'</section>';
 body+='<section><h2>Sayfa başlıkları</h2>'+field('İşletme adı','brand',d.brand)+field('Alt başlık','subtitle',d.subtitle)+field('Ödeme sayfası başlığı','heading',d.heading)+'</section>';
 body+='<section><h2>Değişiklikleri yayınla</h2><label class="check"><input type="checkbox" required name="confirm" value="yes"> Alıcı adlarını, IBAN numaralarını ve bağlantıları kontrol ettim. Yayınlanmasını onaylıyorum.</label><button class="full">Kaydet ve yayınla</button><p class="muted">İki ödeme adresi de GitHub üzerinden otomatik güncellenir. Yayınlama birkaç saniye sürebilir.</p></section></form><footer>QR kodu aynı kalır. Panel oturumu 30 dakika sonra sona erer.</footer>';
 send(res,status,body);
}
async function form(req){if(!/^application\/x-www-form-urlencoded(?:;|$)/i.test(req.headers['content-type']||''))throw Error('Geçersiz istek.');let chunks=[],n=0;for await(const chunk of req){n+=chunk.length;if(n>16000)throw Error('Form çok büyük.');chunks.push(chunk);}return new URLSearchParams(Buffer.concat(chunks).toString('utf8'));}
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
   const given=crypto.scryptSync(value,salt,64);if(!crypto.timingSafeEqual(given,passwordHash)){failures.push(Date.now());login(res,'Hatalı şifre.',401);return;}
   failures=[];sessions.delete(cookie(req));if(sessions.size>=100)sessions.delete(sessions.keys().next().value);
   const id=crypto.randomBytes(32).toString('hex');sessions.set(id,{csrf:crypto.randomBytes(32).toString('hex'),expires:Date.now()+SESSION_AGE});
   res.setHeader('Set-Cookie','__Host-reds='+id+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=1800');redirect(res,'/');return;
  }
  const s=session(req);if(!s){login(res,'',req.method==='GET'?200:401);return;}
  if(path==='/logout'&&req.method==='POST'){const data=await form(req);if(data.get('csrf')!==s.csrf){send(res,403,'Geçersiz istek.');return;}sessions.delete(cookie(req));res.setHeader('Set-Cookie','__Host-reds=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0');redirect(res,'/');return;}
  if(path==='/'&&req.method==='GET'){const site=await readSite();panel(res,s,extract(site.html),site.sha);return;}
  if(path==='/save'&&req.method==='POST'){
   const data=await form(req);if(data.get('csrf')!==s.csrf){send(res,403,'Geçersiz istek.');return;}
   const site=await readSite(),old=extract(site.html);if(data.get('sha')!==site.sha){panel(res,s,old,site.sha,'Sayfa başka bir yerde değişti. Güncel değerleri kontrol edip tekrar kaydedin.',409);return;}
   if(data.get('confirm')!=='yes'){panel(res,s,old,site.sha,'Yayınlama onayı gereklidir.',400);return;}
   let val;try{val=validate(data,old);}catch(e){panel(res,s,old,site.sha,e.message,400);return;}
   const updated=modify(site.html,val);if(updated===site.html){panel(res,s,old,site.sha,'Değişiklik bulunamadı.');return;}
   const saved=await api('PUT',{message:'Update Reds payment details from admin panel',content:Buffer.from(updated).toString('base64'),sha:site.sha,branch:'main'});
   panel(res,s,val,saved.content.sha,'Kaydedildi. Render yeni sürümü yayınlıyor; ödeme sayfasını biraz sonra kontrol edin.',200,true);return;
  }
  send(res,404,'Sayfa bulunamadı.');
 }catch(e){if(!res.headersSent)send(res,500,'<div class="notice">İşlem tamamlanamadı. Güvenliğiniz için değişiklik durduruldu. GitHub erişim anahtarını ve bağlantıyı kontrol edip tekrar deneyin.</div><a href="/">Panele dön</a>');else res.end();}
});
app.requestTimeout=20000;app.headersTimeout=10000;
if(require.main===module)app.listen(Number(process.env.PORT||10000),'0.0.0.0');
module.exports={extract,validate,modify,ibanValid,app};
