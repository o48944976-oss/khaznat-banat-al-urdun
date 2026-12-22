import {Buffer} from 'node:buffer';
import {ASSETS} from './assets.mjs';
import {validation as V} from './validation.mjs';
import {capabilities,configured,oauthURL,exchangeOAuth,oauthFailureReference,googleConnectivity,random,sha,signal,validPushEndpoint,sendPush,LiveInbox} from './integrations.mjs';
export {LiveInbox};
const {fail,str,id}=V;
const ORDERED_IMAGES='SELECT x.id FROM item_images x LEFT JOIN market_item_image_order o ON o.image_id=x.id WHERE x.item_id=i.id ORDER BY o.position IS NULL,COALESCE(o.position,x.position)';
const LIST=`SELECT i.id,i.user_id,i.title,i.description,i.price_fils,i.location,i.category,i.size,i.condition,i.status,i.created_at,u.name seller_name,u.status seller_status,COALESCE(d.brand,'') brand,COALESCE(d.color,'') color,COALESCE(d.neighborhood,'') neighborhood,COALESCE(d.delivery,0) delivery,COALESCE(d.negotiable,0) negotiable,COALESCE(d.reserved,0) reserved,COALESCE(d.review,'approved') review,COALESCE(d.review_note,'') review_note,CASE WHEN COALESCE(d.promoted_until,0)>unixepoch()*1000 THEN 1 ELSE 0 END promoted,COALESCE(pr.verified,0) seller_verified,(SELECT COUNT(*) FROM market_views WHERE item_id=i.id) views,
 (SELECT json_group_array(id) FROM (${ORDERED_IMAGES})) image_ids FROM items i JOIN users u ON u.id=i.user_id LEFT JOIN listing_details d ON d.item_id=i.id LEFT JOIN market_profiles pr ON pr.user_id=u.id`;
const ACTIVE="i.status='active' AND u.status='active' AND COALESCE(d.review,'approved')='approved'";
const VISIBLE="i.status IN ('active','sold') AND u.status='active' AND COALESCE(d.review,'approved')='approved'";
const NOT_BLOCKED='NOT EXISTS(SELECT 1 FROM market_blocks b WHERE (b.user_id=? AND b.blocked_id=i.user_id) OR (b.user_id=i.user_id AND b.blocked_id=?))';
const COVER='('+ORDERED_IMAGES+' LIMIT 1)';
const DATE="strftime('%Y-%m-%dT%H:%M:%fZ','now')";
const parse=rows=>rows.map(r=>({...r,price:r.price_fils/1000,image_ids:JSON.parse(r.image_ids||'[]')}));
function hasETag(request,tag){
 return (request.headers.get('If-None-Match')??'').split(',').some(value=>{
  const validator=value.trim();
  return validator==='*'||validator.replace(/^W\//,'')===tag;
 });
}
const bytes=n=>Buffer.from(crypto.getRandomValues(new Uint8Array(n)));
const digest=async x=>Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(x))).toString('hex');
const LIFE=7*24*60*60*1000;
async function derive(pw,salt){
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(pw),'PBKDF2',false,['deriveBits']);
 return Buffer.from(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:Buffer.from(salt,'hex'),iterations:100000},key,256)).toString('hex');
}
async function hashPassword(pw){const salt=bytes(16).toString('hex');return 'pbkdf2$'+salt+'$'+await derive(pw,salt)}
async function verifyPassword(pw,encoded){
 if(typeof pw!=='string'||pw.length<1||pw.length>128)return false;
 const [kind,salt,key]=String(encoded||'').split('$');
 const valid=kind==='pbkdf2'&&/^[a-f0-9]{32}$/.test(salt||'')&&/^[a-f0-9]{64}$/.test(key||'');
 const got=await derive(pw,valid?salt:'00000000000000000000000000000000');
 const expected=valid?key:'0'.repeat(64);let diff=0;for(let i=0;i<64;i++)diff|=got.charCodeAt(i)^expected.charCodeAt(i);
 return valid&&diff===0;
}
const publicUser=u=>({id:u.id,name:u.name,phone:u.phone.startsWith('oauth:')?null:u.phone,email:u.email,location:u.location,role:u.role,bio:u.bio||'',created_at:u.created_at,avatar:u.avatar??null,moderator:!!u.moderator,verified:!!u.verified,phone_verified:!!u.phone_verified,password_login:u.password_hash?.startsWith('pbkdf2$')??false});
const security={'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer','Permissions-Policy':'camera=(), microphone=(), geolocation=()','Content-Security-Policy':"default-src 'self'; img-src 'self' data: blob:; style-src 'self'; script-src 'self' https://challenges.cloudflare.com; connect-src 'self' https://challenges.cloudflare.com wss:; frame-src https://challenges.cloudflare.com; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'",'Strict-Transport-Security':'max-age=31536000'};
async function handle(req,env,ctx){
 const db=env.DB,stmt=(sql,...p)=>db.prepare(sql).bind(...p),get=(sql,...p)=>stmt(sql,...p).first(),all=async(sql,...p)=>(await stmt(sql,...p).all()).results,run=async(sql,...p)=>(await stmt(sql,...p).run()).meta,batch=statements=>db.batch(statements);
 let cookie;
 const reply=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{...security,'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...(cookie?{'Set-Cookie':cookie}:{})}});
 const token=/(?:^|;\s*)khazna_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.get('Cookie')||'')?.[1];
 const cookieValue=(value,maxAge)=>'khazna_session='+value+'; Path=/; HttpOnly; SameSite=Lax; Secure; Max-Age='+maxAge;
 async function identify(){if(!token)return null;return get("SELECT u.*,p.bio,p.verified,p.phone_verified,p.moderator,a.version avatar FROM sessions s JOIN users u ON u.id=s.user_id LEFT JOIN market_profiles p ON p.user_id=u.id LEFT JOIN market_avatars a ON a.user_id=u.id WHERE s.hash=? AND s.expires>? AND u.status='active' AND u.password_hash IS NOT NULL",await digest(token),Date.now())}
 async function newSession(userId){const t=bytes(32).toString('hex');await run('INSERT INTO sessions VALUES (?,?,?)',await digest(t),userId,Date.now()+LIFE);cookie=cookieValue(t,LIFE/1000)}
 async function logout(){if(token)await run('DELETE FROM sessions WHERE hash=?',await digest(token));cookie=cookieValue('',0)}
 async function rate(key,max,period){
  const h=await digest(key),now=Date.now(),r=await get('INSERT INTO rate_limits(key,hits,until) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET hits=CASE WHEN until<? THEN 1 ELSE hits+1 END,until=CASE WHEN until<? THEN excluded.until ELSE until END RETURNING hits',h,now+period,now,now);
  if(r.hits>max)fail(429,'محاولات كثيرة، انتظر قليلاً ثم حاول مجدداً');
 }
 function requireUser(u){if(!u)fail(401,'سجّل الدخول أولاً');return u}
 function requireAdmin(u){requireUser(u);if(u.role!=='admin')fail(403,'هذه الصلاحية للإدارة فقط')}
 async function findItem(n){const i=await get('SELECT * FROM items WHERE id=?',n);if(!i)fail(404,'الإعلان غير موجود');return i}
 async function thread(n,u){
  requireUser(u);const c=await get(`SELECT p.*,CASE WHEN p.low_id=? THEN p.high_id ELSE p.low_id END other_id
   FROM market_pairs p JOIN conversations c ON MIN(c.buyer_id,c.seller_id)=p.low_id AND MAX(c.buyer_id,c.seller_id)=p.high_id
   WHERE c.id=? AND (p.low_id=? OR p.high_id=?)`,u.id,n,u.id,u.id);
  if(!c)fail(404,'المحادثة غير موجودة');return c
 }
 const pairWhere=c=>[c.low_id,c.high_id];
 const conversationIds='SELECT id FROM conversations WHERE MIN(buyer_id,seller_id)=? AND MAX(buyer_id,seller_id)=?';
 const profile=uid=>get('SELECT u.*,p.bio,p.verified,p.phone_verified,p.moderator,a.version avatar FROM users u LEFT JOIN market_profiles p ON p.user_id=u.id LEFT JOIN market_avatars a ON a.user_id=u.id WHERE u.id=?',uid);
 const blocked=(a,b)=>get('SELECT 1 FROM market_blocks WHERE (user_id=? AND blocked_id=?) OR (user_id=? AND blocked_id=?)',a,b,b,a);
 const back=promise=>{if(ctx?.waitUntil)ctx.waitUntil(promise.catch(()=>{}));else promise.catch(()=>{})};
 const live=ids=>back(signal(env,ids));
 const note=async(user,kind,title,body='',item=null,thread=null)=>{
  await run('INSERT INTO market_notifications(user_id,kind,title,body,item_id,thread_id) VALUES(?,?,?,?,?,?)',user,kind,title,body,item,thread);
  live([user]);
  if(capabilities(env).push)back((async()=>{for(const sub of await all('SELECT * FROM market_push WHERE user_id=? LIMIT 5',user)){
   try{const status=await sendPush(env,sub,{title:'WESAM FASHION',body:kind==='message'?'وصلتك رسالة جديدة':title,url:thread?'/?chat='+thread:item?'/?item='+item:'/?notifications=1'});if(status===404||status===410)await run('DELETE FROM market_push WHERE endpoint=?',sub.endpoint)}catch{}
  }})())
 };
 const categoryTree=(activeOnly=true)=>all('SELECT c.name,c.active,p.parent_name FROM market_categories c LEFT JOIN market_category_parents p ON p.name=c.name'+(activeOnly?' WHERE c.active=1':'')+' ORDER BY c.position,c.name');
 const categories=async()=> (await categoryTree()).map(x=>x.name);
 const governorates=(activeOnly=true)=>all('SELECT code,name,active FROM market_governorates'+(activeOnly?' WHERE active=1':'')+' ORDER BY position');
 async function governorate(value,previous=''){
  if(value===undefined)return previous;
  const code=str(value,'المحافظة',0,24);
  if(code&&code!==previous&&!await get('SELECT 1 FROM market_governorates WHERE code=? AND active=1',code))fail(400,'المحافظة غير متاحة');
  return code;
 }
 const itemGovernorate=n=>get('SELECT g.code,g.name FROM market_item_governorates i JOIN market_governorates g ON g.code=i.code WHERE i.item_id=?',n);
 const listingValues=async(b,oldCategory)=>V.listing(b,[...await categories(),...(oldCategory?[oldCategory]:[])]);
 const detailValues=b=>[str(b.brand??'','الماركة',0,60),str(b.color??'','اللون',0,40),str(b.neighborhood??'','الحي',0,80),b.delivery===true||b.delivery==='1'?1:0,b.negotiable===true||b.negotiable==='1'?1:0];
 async function reviewStatus(u){return u.role==='admin'||(await get("SELECT value FROM market_settings WHERE key='review_required'"))?.value!=='1'?'approved':'pending'}
 async function announceListing(n){
  const i=await get(LIST+' WHERE i.id=? AND '+ACTIVE,n);if(!i)return;
  // Insert for every matching subscriber in one SQL statement. Never send alerts after blocking.
  await run(`INSERT INTO market_notifications(user_id,kind,title,body,item_id)
    SELECT a.user_id,'new_listing','قطعة جديدة تناسب اهتماماتك',?,? FROM (
     SELECT user_id FROM market_follows WHERE seller_id=?
     UNION SELECT s.user_id FROM market_saved_searches s LEFT JOIN market_search_governorates g ON g.search_id=s.id
     WHERE (g.code IS NULL OR g.code=(SELECT code FROM market_item_governorates WHERE item_id=?))
      AND (category='' OR category=?) AND (location='' OR instr(?,location)>0)
      AND (size='' OR lower(size)=lower(?)) AND (condition='' OR condition=?) AND max_price>=? AND min_price<=?
      AND (brand='' OR lower(brand)=lower(?)) AND (color='' OR lower(color)=lower(?)) AND (neighborhood='' OR lower(neighborhood)=lower(?))
      AND (delivery=0 OR ?=1) AND (verified=0 OR ?=1) AND (q='' OR instr(?,q)>0 OR instr(?,q)>0)
    ) a JOIN users u ON u.id=a.user_id WHERE a.user_id<>? AND u.status='active'
    AND NOT EXISTS(SELECT 1 FROM market_blocks b WHERE (b.user_id=a.user_id AND b.blocked_id=?) OR (b.user_id=? AND b.blocked_id=a.user_id))
    AND NOT EXISTS(SELECT 1 FROM market_notifications m WHERE m.user_id=a.user_id AND m.kind='new_listing' AND m.item_id=?)`,
    i.title,n,i.user_id,n,i.category,i.location,i.size,i.condition,i.price_fils,i.price_fils,i.brand,i.color,i.neighborhood,i.delivery,i.seller_verified,i.title,i.description,i.user_id,i.user_id,i.user_id,n);
  const recipients=await all("SELECT user_id FROM market_notifications WHERE item_id=? AND kind='new_listing' ORDER BY id DESC LIMIT 20",n);live(recipients.map(x=>x.user_id));
 }
 async function priceChange(n,price){
  await run(`INSERT INTO market_notifications(user_id,kind,title,item_id) SELECT a.user_id,'price','انخفض سعر قطعة تتابعينها',a.item_id
    FROM market_price_alerts a JOIN items i ON i.id=a.item_id JOIN users u ON u.id=a.user_id WHERE a.item_id=? AND a.last_price>? AND u.status='active'
    AND NOT EXISTS(SELECT 1 FROM market_blocks b WHERE (b.user_id=a.user_id AND b.blocked_id=i.user_id) OR (b.user_id=i.user_id AND b.blocked_id=a.user_id))`,n,price);
  const rows=await all('SELECT user_id FROM market_price_alerts WHERE item_id=? AND last_price>? LIMIT 20',n,price);live(rows.map(x=>x.user_id));
  await run('UPDATE market_price_alerts SET last_price=? WHERE item_id=?',price,n);
 }
 const audit=(u,action,target)=>stmt('INSERT INTO audit(actor_id,action,target_id) VALUES(?,?,?)',u.id,action,target);
 const addImages=(key,pics)=>pics.map(img=>stmt(`WITH slots(position) AS (VALUES(0),(1),(2),(3))
   INSERT INTO item_images(item_id,mime,content,position)
   SELECT i.id,?,?,slots.position FROM items i CROSS JOIN slots WHERE i.publish_key=?
    AND NOT EXISTS (SELECT 1 FROM item_images x WHERE x.item_id=i.id AND x.position=slots.position)
   ORDER BY slots.position LIMIT 1`,img.mime,img.content.toString('base64'),key));
 try{
  const url=new URL(req.url),p=url.pathname,m=req.method,ip=req.headers.get('CF-Connecting-IP')||'unknown',match=r=>p.match(r);
  if(!p.startsWith('/api/')){
   if(!['GET','HEAD'].includes(m))fail(405,'طلب غير مدعوم');
   const file=Object.hasOwn(ASSETS,p)?ASSETS[p]:null;if(!file)fail(404,'الصفحة غير موجودة');
   const headers={...security,'Content-Type':file.type,'Cache-Control':'no-cache',ETag:file.etag,...(p==='/sw.js'?{'Service-Worker-Allowed':'/'}:{})};
   if(file.disposition)headers['Content-Disposition']=file.disposition;
   if(hasETag(req,file.etag))return new Response(null,{status:304,headers});
   const asset=m==='HEAD'?null:file.gzip?new Blob([Buffer.from(file.body,'base64')]).stream().pipeThrough(new DecompressionStream('gzip')):file.base64?Buffer.from(file.body,'base64'):file.body;
   return new Response(asset,{headers});
  }
  if(!['GET','HEAD'].includes(m)&&!/^\/api\/oauth\/apple\/callback$/.test(p)){
   if(req.headers.get('Origin')!==url.origin||req.headers.get('Sec-Fetch-Site')==='cross-site')fail(403,'مصدر الطلب غير مسموح');
  }
  const u=await identify();
  async function readText(type,limit){
   if(req.headers.get('Content-Type')?.split(';',1)[0].trim().toLowerCase()!==type)fail(415,'نوع الطلب غير مدعوم');
   if(Number(req.headers.get('Content-Length'))>limit)fail(413,'حجم الطلب كبير جداً');
   let total=0;const chunks=[];if(!req.body)fail(400,'بيانات الطلب غير صالحة');
   const reader=req.body.getReader();while(true){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>limit){await reader.cancel().catch(()=>{});fail(413,'حجم الطلب كبير جداً')}chunks.push(value)}
   return Buffer.concat(chunks).toString('utf8');
  }
  async function read(){
   const limit=(p==='/api/items'||/^\/api\/items\/\d+$/.test(p))&&['POST','PUT'].includes(m)?6*1024*1024:/^\/api\/conversations\/\d+\/messages$/.test(p)&&m==='POST'?1500000:p==='/api/me'&&m==='PUT'?185*1024:48*1024;
   const raw=await readText('application/json',limit);
   let v;try{v=JSON.parse(raw)}catch{fail(400,'بيانات الطلب غير صالحة')}
   if(!v||typeof v!=='object'||Array.isArray(v))fail(400,'بيانات الطلب غير صالحة');
   if(u&&!await identify())fail(401,'انتهت الجلسة');return v;
  }
  let a;
  if(m==='GET'&&p==='/api/config'){
   const tree=await categoryTree();
   return reply({...capabilities(env),categories:tree.map(x=>x.name),categoryTree:tree,governorates:await governorates(),cities:await all('SELECT code,name FROM market_cities WHERE active=1 ORDER BY name'),turnstile:env.TURNSTILE_SITE_KEY||null,review_required:(await get("SELECT value FROM market_settings WHERE key='review_required'"))?.value==='1'});
  }
  if(m==='POST'&&p==='/api/otp/send')fail(503,'التحقق برسائل SMS غير متاح');
  const oauthMatch=match(/^\/api\/oauth\/(google|apple|facebook)\/(start|callback)$/);
  if(oauthMatch){
   const [,provider,step]=oauthMatch;if(!configured(env,provider))fail(503,'طريقة الدخول غير مفعّلة بعد');
   if(url.origin!==env.PUBLIC_ORIGIN)fail(400,'استخدمي رابط الموقع الرئيسي');
   if(step==='start'&&m==='GET'){
    await rate('oauth:'+ip,15,900000);const state=random(),verifier=random(),nonce=random();
    await run('INSERT INTO market_oauth_states VALUES(?,?,?,?,?)',await sha(state),provider,verifier,nonce,Date.now()+600000);
    return new Response(null,{status:302,headers:{...security,Location:await oauthURL(env,provider,state,verifier,nonce),'Cache-Control':'no-store','Set-Cookie':'khazna_oauth='+state+'; Path=/api/oauth/; HttpOnly; Secure; SameSite=None; Max-Age=600'}});
   }
   if(step==='callback'&&(m==='GET'||(m==='POST'&&provider==='apple'))){
    const params=m==='POST'?new URLSearchParams(await readText('application/x-www-form-urlencoded',32768)):url.searchParams;
    const state=params.get('state')||'',code=params.get('code')||'',savedCookie=/(?:^|;\s*)khazna_oauth=([A-Za-z0-9_-]{43})(?:;|$)/.exec(req.headers.get('Cookie')||'')?.[1];
    if(!state||state!==savedCookie||!code||code.length>4096)fail(400,'تعذر التحقق من جلسة الدخول؛ حاولي مجدداً');
    const saved=await get('DELETE FROM market_oauth_states WHERE hash=? AND provider=? AND expires>? RETURNING verifier,nonce',await sha(state),provider,Date.now());
    if(!saved)fail(400,'انتهت جلسة التحقق');
    let person;try{person=await exchangeOAuth(env,provider,code,saved.verifier,saved.nonce,params.get('user'))}catch(error){
     const reference=oauthFailureReference(error);
     // Only a fixed diagnostic category is returned; never expose provider payloads or credentials.
     const page='<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>تعذر تسجيل الدخول | WESAM FASHION</title><link rel="stylesheet" href="/styles.css"></head><body><main class="panel"><h1>تعذر إكمال تسجيل الدخول</h1><p>لم يتم تسجيل الدخول. يمكنك العودة إلى الموقع والمحاولة مرة أخرى أو استخدام رقم الهاتف.</p><p>رمز المشكلة: <bdi>'+reference+'</bdi></p><p><a href="/" class="btn primary">العودة إلى WESAM FASHION</a></p></main></body></html>';
     return new Response(page,{status:502,headers:{...security,'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Set-Cookie':'khazna_oauth=; Path=/api/oauth/; HttpOnly; Secure; SameSite=None; Max-Age=0'}});
    }
    let row=await get('SELECT u.* FROM market_identities x JOIN users u ON u.id=x.user_id WHERE x.provider=? AND x.subject=?',provider,person.subject);
    if(!row){
     // Never merge with a pre-existing account based on an email address.
     const key='oauth:'+random(),name=String(person.name||'عضوة جديدة').trim().slice(0,60)||'عضوة جديدة',em=person.email&&String(person.email).length<=254&&!await get('SELECT id FROM users WHERE email=?',person.email)?V.email(person.email):null;
     try{await batch([stmt('INSERT INTO users(phone,email,name,password_hash) VALUES(?,?,?,?)',key,em,name,'oauth-disabled$'+random()),stmt('INSERT INTO market_identities(provider,subject,user_id) SELECT ?,?,id FROM users WHERE phone=?',provider,person.subject,key)])}catch(e){if(!String(e.message).includes('UNIQUE'))throw e}
     row=await get('SELECT u.* FROM market_identities x JOIN users u ON u.id=x.user_id WHERE x.provider=? AND x.subject=?',provider,person.subject);
    }
    if(!row||row.status!=='active')fail(403,'الحساب غير متاح');
    await logout();await newSession(row.id);
    const headers=new Headers({...security,Location:'/?signedin=1','Cache-Control':'no-store'});headers.append('Set-Cookie',cookie);headers.append('Set-Cookie','khazna_oauth=; Path=/api/oauth/; HttpOnly; Secure; SameSite=None; Max-Age=0');
    return new Response(null,{status:303,headers});
   }
   fail(405,'طلب غير صالح');
  }
  if(m==='POST'&&p==='/api/visit'){
   const day=new Date(Date.now()+10800000).toISOString().slice(0,10),viewer=await digest(day+':'+(env.VISIT_SALT||'wesam')+':'+ip+':'+(req.headers.get('User-Agent')||''));
   await rate('visit:'+ip,30,60000);await run('INSERT OR IGNORE INTO market_visits VALUES(?,?)',day,viewer);return reply({ok:true});
  }
  if(m==='POST'&&p==='/api/presence'){
   requireUser(u);const now=Date.now();await run('INSERT INTO market_profiles(user_id,last_seen) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET last_seen=excluded.last_seen WHERE last_seen<?',u.id,now,now-45000);return reply({ok:true});
  }
  if(m==='GET'&&p==='/api/live'){
   requireUser(u);if(!env.LIVE)fail(503,'التحديث اللحظي غير مفعّل');if(req.headers.get('Origin')!==url.origin||req.headers.get('Upgrade')!=='websocket')fail(400,'طلب غير صالح');
   return env.LIVE.get(env.LIVE.idFromName(String(u.id))).fetch('https://inbox.internal/socket',{headers:{Upgrade:'websocket'}});
  }
  if((a=match(/^\/api\/items\/(\d+)\/images\/(\d+)$/))&&m==='DELETE'){
   requireUser(u);const n=id(a[1]),image=id(a[2]),i=await findItem(n);if(i.user_id!==u.id)fail(403,'الصورة ليست لك');
   if(!(await run('DELETE FROM item_images WHERE id=? AND item_id=?',image,n)).changes)fail(404,'الصورة غير موجودة');return reply({ok:true});
  }
  if((a=match(/^\/api\/items\/(\d+)\/image-order$/))&&m==='PUT'){
   requireUser(u);const n=id(a[1]),b=await read(),i=await findItem(n);
   if(i.user_id!==u.id||['hidden','deleted'].includes(i.status))fail(403,'لا يمكنك تعديل ترتيب هذه الصور');
   if(!Array.isArray(b.ids)||!b.ids.length||b.ids.length>4)fail(400,'أرسلي ترتيب صور الإعلان');
   const ids=b.ids.map(id);if(new Set(ids).size!==ids.length)fail(400,'ترتيب الصور غير صالح');
   const result=await run(`WITH requested AS (SELECT key, value FROM json_each(?)), eligible AS (
    SELECT x.id, requested.key position FROM requested JOIN item_images x ON x.id=requested.value WHERE x.item_id=?
   ) INSERT OR REPLACE INTO market_item_image_order(image_id,position) SELECT id,position FROM eligible
   WHERE (SELECT COUNT(*) FROM eligible)=? AND (SELECT COUNT(*) FROM item_images WHERE item_id=?)=?
   AND EXISTS (SELECT 1 FROM items WHERE id=? AND user_id=? AND status NOT IN ('hidden','deleted'))`,JSON.stringify(ids),n,ids.length,n,ids.length,n,u.id);
   if(!result.changes)fail(409,'تغيّرت الصور. أعيدي فتح الإعلان لتعديل الترتيب.');return reply({ok:true});
  }
  if((a=match(/^\/api\/items\/(\d+)\/view$/))&&m==='POST'){
   const n=id(a[1]),i=await get(LIST+' WHERE i.id=? AND '+ACTIVE,n);if(!i)fail(404,'الإعلان غير متاح');if(u?.id===i.user_id)return reply({ok:true});
   const day=new Date(Date.now()+10800000).toISOString().slice(0,10),viewer=await digest(day+':'+(env.VISIT_SALT||'wesam')+':'+(u?'u'+u.id:ip+':'+(req.headers.get('User-Agent')||'')));
   await rate('view:'+ip,80,60000);await run('INSERT OR IGNORE INTO market_views VALUES(?,?,?)',n,day,viewer);return reply({ok:true});
  }
  if((a=match(/^\/api\/sellers\/(\d+)$/))&&m==='GET'){
   const n=id(a[1]),seller=await get(`SELECT u.id,u.name,u.location,u.created_at,COALESCE(p.bio,'') bio,COALESCE(p.verified,0) verified,COALESCE(p.phone_verified,0) phone_verified,
    (SELECT COUNT(*) FROM market_follows WHERE seller_id=u.id) followers,
    (SELECT COUNT(*) FROM market_reviews WHERE seller_id=u.id) rating_count,
    (SELECT ROUND(AVG(rating),1) FROM market_reviews WHERE seller_id=u.id) rating
    FROM users u LEFT JOIN market_profiles p ON p.user_id=u.id WHERE u.id=? AND u.status='active'`,n);
   if(!seller||(u&&await blocked(u.id,n)))fail(404,'الحساب غير متاح');
   const ads=parse(await all(LIST+' WHERE i.user_id=? AND '+VISIBLE+' ORDER BY i.id DESC LIMIT 150',n)),reviews=await all('SELECT r.rating,r.body,r.created_at,u.name reviewer FROM market_reviews r JOIN users u ON u.id=r.reviewer_id WHERE r.seller_id=? ORDER BY r.created_at DESC LIMIT 30',n);
   seller.avatar=(await get('SELECT version FROM market_avatars WHERE user_id=?',n))?.version??null;
   return reply({seller,items:ads,reviews,following:!!(u&&await get('SELECT 1 FROM market_follows WHERE user_id=? AND seller_id=?',u.id,n))});
  }
  if((a=match(/^\/api\/sellers\/(\d+)\/follow$/))&&['PUT','DELETE'].includes(m)){
   requireUser(u);const n=id(a[1]);if(n===u.id||!await get("SELECT 1 FROM users WHERE id=? AND status='active'",n)||await blocked(u.id,n))fail(400,'الحساب غير متاح');
   if(m==='PUT')await run('INSERT OR IGNORE INTO market_follows VALUES(?,?)',u.id,n);else await run('DELETE FROM market_follows WHERE user_id=? AND seller_id=?',u.id,n);return reply({ok:true});
  }
  if((a=match(/^\/api\/sellers\/(\d+)\/review$/))&&m==='POST'){
   requireUser(u);const n=id(a[1]);if(n===u.id||await blocked(u.id,n))fail(400,'لا يمكن تقييم هذا الحساب');
   const pair=await get('SELECT * FROM market_pairs WHERE low_id=? AND high_id=?',Math.min(u.id,n),Math.max(u.id,n));
   if(!pair||!await get('SELECT 1 FROM messages WHERE conversation_id IN ('+conversationIds+') AND sender_id=?',...pairWhere(pair),n)||!await get('SELECT 1 FROM messages WHERE conversation_id IN ('+conversationIds+') AND sender_id=?',...pairWhere(pair),u.id))fail(403,'يمكن التقييم بعد تبادل الرسائل مع البائعة');
   const b=await read(),rating=Number(b.rating);if(!Number.isInteger(rating)||rating<1||rating>5)fail(400,'التقييم من 1 إلى 5');
   await rate('review:'+u.id,15,3600000);await run('INSERT INTO market_reviews(reviewer_id,seller_id,rating,body) VALUES(?,?,?,?) ON CONFLICT(reviewer_id,seller_id) DO UPDATE SET rating=excluded.rating,body=excluded.body,created_at=CURRENT_TIMESTAMP',u.id,n,rating,str(b.body??'','التقييم',0,500));return reply({ok:true});
  }
  if((a=match(/^\/api\/blocks\/(\d+)$/))&&['PUT','DELETE'].includes(m)){
   requireUser(u);const n=id(a[1]);if(n===u.id||!await get('SELECT 1 FROM users WHERE id=?',n))fail(400,'المستخدم غير صالح');
   if(m==='PUT')await batch([stmt('INSERT OR IGNORE INTO market_blocks VALUES(?,?)',u.id,n),stmt('DELETE FROM market_follows WHERE (user_id=? AND seller_id=?) OR (user_id=? AND seller_id=?)',u.id,n,n,u.id)]);else await run('DELETE FROM market_blocks WHERE user_id=? AND blocked_id=?',u.id,n);live([u.id,n]);return reply({ok:true});
  }
  if(m==='GET'&&p==='/api/blocks'){requireUser(u);return reply(await all('SELECT u.id,u.name FROM market_blocks b JOIN users u ON u.id=b.blocked_id WHERE b.user_id=?',u.id))}
  if(m==='GET'&&p==='/api/following'){requireUser(u);return reply(await all('SELECT u.id,u.name,u.location FROM market_follows f JOIN users u ON u.id=f.seller_id WHERE f.user_id=? AND u.status=\'active\'',u.id))}
  if(m==='GET'&&p==='/api/notifications'){requireUser(u);return reply({items:url.searchParams.get('count')==='1'?[]:await all('SELECT * FROM market_notifications WHERE user_id=? ORDER BY id DESC LIMIT 100',u.id),unread:(await get('SELECT COUNT(*) n FROM market_notifications WHERE user_id=? AND read_at IS NULL',u.id)).n})}
  if(m==='POST'&&p==='/api/notifications/read'){requireUser(u);await run('UPDATE market_notifications SET read_at=CURRENT_TIMESTAMP WHERE user_id=? AND read_at IS NULL',u.id);return reply({ok:true})}
  if(m==='GET'&&p==='/api/searches'){requireUser(u);return reply(await all("SELECT s.*,COALESCE(g.code,'') governorate FROM market_saved_searches s LEFT JOIN market_search_governorates g ON g.search_id=s.id WHERE s.user_id=? ORDER BY s.id DESC LIMIT 30",u.id))}
  if(m==='POST'&&p==='/api/searches'){
   requireUser(u);const b=await read();if((await get('SELECT COUNT(*) n FROM market_saved_searches WHERE user_id=?',u.id)).n>=30)fail(409,'الحد الأقصى 30 بحثاً');
   const price=b.max_price===''||b.max_price==null?100000000:Math.round(Number(b.max_price)*1000),min=b.min_price===''||b.min_price==null?0:Math.round(Number(b.min_price)*1000);if(!Number.isSafeInteger(price)||!Number.isSafeInteger(min)||min<0||price<min||price>100000000)fail(400,'السعر غير صالح');
   const code=await governorate(b.governorate);
   await batch([stmt('INSERT INTO market_saved_searches(user_id,label,q,category,location,size,condition,brand,color,neighborhood,min_price,max_price,delivery,verified) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',u.id,str(b.label||'بحثي','اسم البحث',1,80),str(b.q??'','بحث',0,100),str(b.category??'','قسم',0,80),str(b.location??'','مدينة',0,80),str(b.size??'','مقاس',0,40),str(b.condition??'','حالة',0,40),str(b.brand??'','ماركة',0,60),str(b.color??'','لون',0,40),str(b.neighborhood??'','حي',0,80),min,price,b.delivery==='1'?1:0,b.verified==='1'?1:0),
    ...(code?[stmt('INSERT INTO market_search_governorates(search_id,code) VALUES(last_insert_rowid(),?)',code)]:[])]);return reply({ok:true},201);
  }
  if((a=match(/^\/api\/searches\/(\d+)$/))&&m==='DELETE'){requireUser(u);await run('DELETE FROM market_saved_searches WHERE id=? AND user_id=?',id(a[1]),u.id);return reply({ok:true})}
  if((a=match(/^\/api\/items\/(\d+)\/price-alert$/))&&['PUT','DELETE'].includes(m)){
   requireUser(u);const n=id(a[1]);if(m==='DELETE'){await run('DELETE FROM market_price_alerts WHERE item_id=? AND user_id=?',n,u.id);return reply({ok:true})}
   const i=await get(LIST+' WHERE i.id=? AND '+ACTIVE,n);if(!i||i.user_id===u.id||await blocked(u.id,i.user_id))fail(400,'القطعة غير متاحة للتنبيه');
   await run('INSERT OR REPLACE INTO market_price_alerts VALUES(?,?,?)',u.id,n,i.price_fils);return reply({ok:true});
  }
  if(m==='GET'&&p==='/api/price-alerts'){requireUser(u);return reply(await all('SELECT a.item_id,i.title,i.price_fils FROM market_price_alerts a JOIN items i ON i.id=a.item_id WHERE a.user_id=?',u.id))}
  if(m==='POST'&&p==='/api/push'){
   requireUser(u);if(!capabilities(env).push)fail(503,'الإشعارات الخارجية غير متاحة حالياً');const b=await read();
   if(typeof b.endpoint!=='string'||!validPushEndpoint(b.endpoint)||typeof b.keys?.p256dh!=='string'||typeof b.keys?.auth!=='string'||!/^[-_A-Za-z0-9]{87}$/.test(b.keys.p256dh)||!/^[-_A-Za-z0-9]{22}$/.test(b.keys.auth))fail(400,'اشتراك إشعارات غير صالح');
   await rate('push:'+u.id,10,3600000);await run('INSERT INTO market_push(endpoint,user_id,p256dh,auth) VALUES(?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id,p256dh=excluded.p256dh,auth=excluded.auth',b.endpoint,u.id,b.keys.p256dh,b.keys.auth);return reply({ok:true});
  }
  if(m==='DELETE'&&p==='/api/push'){requireUser(u);const b=await read();await run('DELETE FROM market_push WHERE endpoint=? AND user_id=?',str(b.endpoint,'اشتراك',1,2048),u.id);return reply({ok:true})}
  if((a=match(/^\/api\/items\/(\d+)\/promote$/))&&m==='POST'){
   requireUser(u);const n=id(a[1]),i=await findItem(n);if(i.user_id!==u.id||i.status!=='active')fail(403,'الإعلان غير قابل للترويج');
   await rate('promote:'+u.id,10,3600000);if(await get("SELECT 1 FROM market_promotions WHERE item_id=? AND status='pending'",n))fail(409,'طلب موجود بالفعل');
   const b=await read(),days=Number(b.days||7);if(!Number.isInteger(days)||days<1||days>30)fail(400,'مدة غير صالحة');
   await run('INSERT INTO market_promotions(item_id,user_id,days) VALUES(?,?,?)',n,u.id,days);return reply({ok:true},201);
  }
  if(m==='GET'&&p==='/api/health'){const version=await get("SELECT name FROM migrations WHERE name IN ('003_marketplace','004_governorates') ORDER BY name DESC LIMIT 1");return reply({ok:true,version:version?.name==='004_governorates'?'3.1':version?'3':'2'})}
  if(m==='GET'&&p==='/api/me')return reply({user:u?publicUser(u):null});
  async function botCheck(b){
   if(!env.TURNSTILE_SECRET)return;
   if(typeof b.turnstile!=='string'||!b.turnstile||b.turnstile.length>2048)fail(400,'أكملي التحقق الأمني');
   const r=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',body:new URLSearchParams({secret:env.TURNSTILE_SECRET,response:b.turnstile,remoteip:ip}),signal:AbortSignal.timeout(10000)});const v=await r.json();
   if(!v.success||v.hostname!==url.hostname)fail(400,'تعذر التحقق الأمني، حاولي مجدداً');
  }
  if(m==='POST'&&p==='/api/register'){
   await rate('register:'+ip,8,900000);const b=await read(),ph=V.jordanPhone(b.phone),em=null,name=str(b.name,'الاسم',2,60),pw=V.password(b.password);
   await botCheck(b);
   if(await get('SELECT id FROM users WHERE phone=? OR email=?',ph,em))fail(409,'رقم الهاتف أو البريد الإلكتروني مستخدم');
   const hashed=await hashPassword(pw);let key;
   try{key=(await run('INSERT INTO users(phone,email,name,location,password_hash) VALUES(?,?,?,?,?)',ph,em,name,str(b.location??'','المدينة',0,80),hashed)).last_row_id}catch(e){if(String(e.message).includes('UNIQUE'))fail(409,'رقم الهاتف أو البريد الإلكتروني مستخدم');throw e}
   await newSession(key);return reply({user:publicUser(await profile(key))},201);
  }
  if(m==='POST'&&p==='/api/login'){
   await rate('login:'+ip,15,900000);const b=await read(),ident=str(b.identifier,'رقم الهاتف أو البريد',3,254),key=ident.includes('@')?ident.toLowerCase():V.phone(ident);
   await rate('login-account:'+key,8,900000);const row=await get('SELECT * FROM users WHERE phone=? OR email=?',key,key);
   if(!await verifyPassword(b.password,row?.password_hash)||row?.status!=='active')fail(401,'بيانات الدخول غير صحيحة أو الحساب يحتاج مراجعة الإدارة');
   if(!await get("SELECT id FROM users WHERE id=? AND password_hash=? AND status='active'",row.id,row.password_hash))fail(401,'الحساب غير متاح');
   await logout();await newSession(row.id);return reply({user:publicUser(await profile(row.id))});
  }
  if(m==='POST'&&p==='/api/recovery-code'){
   requireUser(u);await rate('recovery-create:'+u.id,5,900000);const b=await read();
   if(!await verifyPassword(b.password,u.password_hash))fail(400,'كلمة المرور الحالية غير صحيحة');
   if(!await identify())fail(401,'انتهت الجلسة');
   const code=bytes(24).toString('base64url');await run('INSERT INTO recovery_codes(user_id,hash) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET hash=excluded.hash,created_at=CURRENT_TIMESTAMP',u.id,await digest(code));return reply({code});
  }
  if(m==='POST'&&p==='/api/forgot-password'){
   await rate('recovery:'+ip,8,900000);const b=await read(),pn=V.phone(b.phone),pw=V.password(b.newPassword),code=str(b.code,'رمز الاستعادة',32,32);
   const found=await get("SELECT u.id,r.hash FROM users u JOIN recovery_codes r ON r.user_id=u.id WHERE u.phone=? AND u.status='active' AND r.hash=?",pn,await digest(code));if(!found)fail(400,'رقم الهاتف أو رمز الاستعادة غير صحيح');
   const hashed=await hashPassword(pw);
   const results=await batch([stmt("UPDATE users SET password_hash=? WHERE id=? AND status='active' AND EXISTS(SELECT 1 FROM recovery_codes WHERE user_id=? AND hash=?)",hashed,found.id,found.id,found.hash),stmt('DELETE FROM sessions WHERE user_id=? AND EXISTS(SELECT 1 FROM users WHERE id=? AND password_hash=?)',found.id,found.id,hashed),stmt('DELETE FROM recovery_codes WHERE user_id=? AND hash=? AND EXISTS(SELECT 1 FROM users WHERE id=? AND password_hash=?)',found.id,found.hash,found.id,hashed)]);
   if(!results[0].meta.changes)fail(400,'رمز الاستعادة غير صالح');return reply({ok:true});
  }
  if(m==='POST'&&p==='/api/logout'){await logout();return reply({ok:true})}
  if(m==='PUT'&&p==='/api/me'){
   requireUser(u);await rate('profile:'+u.id,10,3600000);const b=await read();
   const edits=[stmt('UPDATE users SET name=?,location=? WHERE id=?',str(b.name,'الاسم',2,60),str(b.location??'','المدينة',0,80),u.id),stmt('INSERT INTO market_profiles(user_id,bio) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET bio=excluded.bio',u.id,str(b.bio??'','نبذة',0,300))];
   if(b.avatar===null)edits.push(stmt('DELETE FROM market_avatars WHERE user_id=?',u.id));
   else if(b.avatar!==undefined){
    const pic=V.images([b.avatar])[0];if(pic.content.length>128*1024)fail(400,'حجم صورة الحساب بعد الضغط كبير');
    edits.push(stmt('INSERT INTO market_avatars VALUES(?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET version=excluded.version,mime=excluded.mime,content=excluded.content',u.id,random(),pic.mime,pic.content.toString('base64')));
   }
   await batch(edits);return reply({user:publicUser(await profile(u.id))});
  }
  if(m==='POST'&&p==='/api/me/deletion-request'){
   requireUser(u);await rate('privacy:'+u.id,3,3600000);
   if(u.role==='admin')fail(403,'يحتاج حذف حساب المالك إلى نقل الإدارة أولاً');
   const b=await read();if(b.confirm!==true||(!u.phone.startsWith('oauth:')&&!await verifyPassword(b.password,u.password_hash)))fail(400,'أكّدي الطلب وبيانات الحساب');
   const results=await batch([stmt(`INSERT INTO reports(user_id,subject,body)
    SELECT ?, 'طلب حذف الحساب والبيانات', 'طلب من صاحبة الحساب المسجّلة. يرجى مراجعة الهوية وأثر الحذف قبل التنفيذ.'
    WHERE NOT EXISTS(SELECT 1 FROM market_privacy_requests WHERE user_id=?)`,u.id,u.id),
    stmt('INSERT INTO market_privacy_requests (user_id,report_id) SELECT ?,last_insert_rowid() WHERE changes()>0',u.id)]);
   return reply({ok:true},results[0].meta.changes?201:200);
  }
  if(m==='PUT'&&p==='/api/me/password'){
   requireUser(u);await rate('password:'+u.id,5,900000);const b=await read(),pw=V.password(b.newPassword);
   if(!await verifyPassword(b.currentPassword,u.password_hash))fail(400,'كلمة المرور الحالية غير صحيحة');
   const hashed=await hashPassword(pw);if(!await identify())fail(401,'انتهت الجلسة');
   const r=await batch([stmt("UPDATE users SET password_hash=? WHERE id=? AND status='active' AND password_hash=?",hashed,u.id,u.password_hash),stmt('DELETE FROM sessions WHERE user_id=? AND EXISTS(SELECT 1 FROM users WHERE id=? AND password_hash=?)',u.id,u.id,hashed),stmt('DELETE FROM recovery_codes WHERE user_id=? AND EXISTS(SELECT 1 FROM users WHERE id=? AND password_hash=?)',u.id,u.id,hashed)]);
   if(!r[0].meta.changes)fail(401,'انتهت الجلسة');await newSession(u.id);return reply({ok:true});
  }
  if(m==='GET'&&p==='/api/items'){
   const q=(url.searchParams.get('q')||'').trim().slice(0,100),cat=url.searchParams.get('category')||'',sort=url.searchParams.get('sort')||'',loc=(url.searchParams.get('location')||'').trim().slice(0,80);
   const page=Math.max(1,Math.min(100000,Number(url.searchParams.get('page'))||1));if(!Number.isInteger(page))fail(400,'صفحة غير صالحة');
   let where=ACTIVE,params=[];
   if(q){where+=" AND (instr(lower(i.title),lower(?))>0 OR instr(lower(i.description),lower(?))>0 OR instr(lower(i.size),lower(?))>0 OR instr(lower(COALESCE(d.brand,'')),lower(?))>0)";params.push(q,q,q,q)}
   if(cat){if(cat.length>80)fail(400,'القسم غير صالح');where+=' AND (i.category=? OR i.category IN (SELECT name FROM market_category_parents WHERE parent_name=?))';params.push(cat,cat)}
   if(loc){where+=' AND instr(i.location,?)>0';params.push(loc)}
   const region=url.searchParams.get('governorate');
   if(region){where+=' AND i.id IN (SELECT item_id FROM market_item_governorates WHERE code=?)';params.push(str(region,'المحافظة',1,24))}
   for(const [key,column,max] of [['size','i.size',40],['condition','i.condition',30],['brand','d.brand',60],['color','d.color',40],['neighborhood','d.neighborhood',80]]){
    const val=(url.searchParams.get(key)||'').trim().slice(0,max);if(val){where+=' AND lower('+column+')=lower(?)';params.push(val)}
   }
   for(const [key,op] of [['min_price','>='],['max_price','<=']]){const v=url.searchParams.get(key);if(v!==null&&v!==''){if(!/^\d{1,6}(\.\d{1,3})?$/.test(v)||Number(v)>100000)fail(400,'سعر غير صالح');where+=' AND i.price_fils'+op+'?';params.push(Math.round(Number(v)*1000))}}
   if(url.searchParams.get('delivery')==='1')where+=' AND d.delivery=1';
   if(url.searchParams.get('verified')==='1')where+=' AND pr.verified=1';
   if(u){where+=' AND '+NOT_BLOCKED;params.push(u.id,u.id)}
   const order=sort==='cheap'?'i.price_fils ASC,i.id DESC':sort==='expensive'?'i.price_fils DESC,i.id DESC':sort==='popular'?'views DESC,i.id DESC':'promoted DESC,i.id DESC';
   const total=(await get('SELECT COUNT(*) count FROM items i JOIN users u ON u.id=i.user_id LEFT JOIN listing_details d ON d.item_id=i.id LEFT JOIN market_profiles pr ON pr.user_id=u.id WHERE '+where,...params)).count;
   return reply({items:parse(await all(LIST+' WHERE '+where+' ORDER BY '+order+' LIMIT 24 OFFSET ?',...params,(page-1)*24)),total,page});
  }
  if(m==='GET'&&p==='/api/my-items'){requireUser(u);return reply(parse(await all(LIST+" WHERE i.user_id=? AND i.status<>'deleted' ORDER BY i.id DESC",u.id)))}
  if(m==='POST'&&p==='/api/items'){
   requireUser(u);await rate('item:'+u.id,12,3600000);const b=await read(),values=await listingValues(b),pics=V.images(b.images),key=crypto.randomUUID(),review=await reviewStatus(u);
   const code=await governorate(b.governorate);
   const rows=await batch([stmt(`INSERT INTO items(user_id,title,description,price_fils,location,category,size,condition,publish_key)
    SELECT ?,?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM items WHERE user_id=? AND status='active')<100 AND NOT EXISTS (
     SELECT 1 FROM items WHERE user_id=? AND status='active' AND lower(title)=lower(?) AND lower(location)=lower(?) AND price_fils=? AND category=?)`,u.id,...values,key,u.id,u.id,values[0],values[3],values[2],values[4]),
   stmt('INSERT INTO listing_details(item_id,brand,color,neighborhood,delivery,negotiable,review) SELECT id,?,?,?,?,?,? FROM items WHERE publish_key=?',...detailValues(b),review,key),
   ...(code?[stmt('INSERT INTO market_item_governorates(item_id,code) SELECT id,? FROM items WHERE publish_key=?',code,key)]:[]),
   ...addImages(key,pics)]);if(!rows[0].meta.changes)fail(409,'يوجد إعلان مطابق أو بلغ حسابك حدّ الإعلانات النشطة');const n=rows[0].meta.last_row_id;
   if(review==='approved')back(announceListing(n));return reply({id:n,review},201);
  }
  if((a=match(/^\/api\/items\/(\d+)$/))){
   const n=id(a[1]),i=await findItem(n);
   if(m==='GET'){
    const row=await get(LIST+' WHERE i.id=?',n);
    const visible=['active','sold'].includes(i.status)&&row.seller_status==='active'&&row.review==='approved';
    const privileged=u?.id===i.user_id||u?.role==='admin'||u?.moderator;
    if((!visible&&!privileged)||(u&&u.id!==i.user_id&&await blocked(u.id,i.user_id)))fail(404,'الإعلان غير متاح');
    if(!privileged)row.review_note='';
    const where=' WHERE i.id<>? AND i.category=? AND '+ACTIVE+(u?' AND '+NOT_BLOCKED:'');
    const similar=visible?await all(LIST+where+' ORDER BY abs(i.price_fils-?),i.id DESC LIMIT 4',n,i.category,...(u?[u.id,u.id]:[]),i.price_fils):[];
    return reply({...parse([row])[0],governorate:await itemGovernorate(n)??null,similar:parse(similar)});
   }
   requireUser(u);if(u.id!==i.user_id&&u.role!=='admin')fail(403,'تعديل الإعلان متاح لصاحبه أو مدير الموقع');
   if(m==='DELETE'){
    await batch([stmt("UPDATE items SET status='deleted' WHERE id=? AND status<>'deleted'",n),...(u.id!==i.user_id?[audit(u,'item_deleted',n)]:[])]);
    return reply({ok:true});
   }
   if(['hidden','deleted'].includes(i.status))fail(403,'الإعلان غير قابل للتعديل');
   if(m==='PUT'){
    const b=await read(),values=await listingValues(b,i.category),pics=V.images(b.images,false)??[],review=await reviewStatus(u);
    const previous=(await itemGovernorate(n))?.code??'',code=await governorate(b.governorate,previous);
    const key=crypto.randomUUID(),statements=[stmt("UPDATE items SET title=?,description=?,price_fils=?,location=?,category=?,size=?,condition=?,publish_key=? WHERE id=? AND status NOT IN ('hidden','deleted') AND (?=0 OR (SELECT COUNT(*) FROM item_images WHERE item_id=?)<=4-?)",...values,key,n,pics.length,n,pics.length),stmt("INSERT INTO listing_details(item_id,brand,color,neighborhood,delivery,negotiable,review) SELECT id,?,?,?,?,?,? FROM items WHERE id=? AND publish_key=? ON CONFLICT(item_id) DO UPDATE SET brand=excluded.brand,color=excluded.color,neighborhood=excluded.neighborhood,delivery=excluded.delivery,negotiable=excluded.negotiable,review=excluded.review,review_note=''",...detailValues(b),review,n,key)];
    if(b.governorate!==undefined){
     if(code)statements.push(stmt('INSERT INTO market_item_governorates(item_id,code) SELECT id,? FROM items WHERE publish_key=? ON CONFLICT(item_id) DO UPDATE SET code=excluded.code',code,key));
     else statements.push(stmt('DELETE FROM market_item_governorates WHERE item_id IN (SELECT id FROM items WHERE publish_key=?)',key));
    }
    statements.push(...addImages(key,pics));
    if(u.id!==i.user_id)statements.push(stmt("INSERT INTO audit(actor_id,action,target_id) SELECT ?,'item_edited',id FROM items WHERE publish_key=?",u.id,key));
    const results=await batch(statements);
    if(!results[0].meta.changes)fail(409,'تعذر حفظ الإعلان. تأكدي من أنه متاح وأن مجموع الصور لا يتجاوز أربع صور.');
    if(review==='approved'&&values[2]<i.price_fils)back(priceChange(n,values[2]));return reply({ok:true,review});
   }
   
  }
  if(m==='PATCH'&&(a=match(/^\/api\/items\/(\d+)\/status$/))){
   requireUser(u);const n=id(a[1]),i=await findItem(n);if(u.id!==i.user_id||['hidden','deleted'].includes(i.status))fail(403,'لا تملك صلاحية تعديل الإعلان');
   const b=await read();if(!['active','sold','reserved'].includes(b.status))fail(400,'حالة غير صالحة');
   if(!(await run("UPDATE items SET status=? WHERE id=? AND user_id=? AND status NOT IN ('hidden','deleted')",b.status==='reserved'?'active':b.status,n,u.id)).changes)fail(403,'الإعلان غير قابل للتعديل');await run('UPDATE listing_details SET reserved=? WHERE item_id=?',b.status==='reserved'?1:0,n);return reply({ok:true});
  }
  if(['GET','HEAD'].includes(m)&&(a=match(/^\/api\/images\/(\d+)$/))){
   const n=id(a[1]),img=await get(`SELECT x.mime,(${VISIBLE}) visible,i.user_id FROM item_images x JOIN items i ON i.id=x.item_id JOIN users u ON u.id=i.user_id LEFT JOIN listing_details d ON d.item_id=i.id WHERE x.id=?`,n);
   if(!img||(!img.visible&&u?.id!==img.user_id&&u?.role!=='admin'&&!u?.moderator))fail(404,'الصورة غير متاحة');
   if(u&&u.id!==img.user_id&&await blocked(u.id,img.user_id))fail(404,'الصورة غير متاحة');
   const tag='"item-image-'+n+'"',headers={...security,'Content-Type':img.mime,'Cache-Control':'private, no-cache',ETag:tag};
   if(hasETag(req,tag))return new Response(null,{status:304,headers});
   if(m==='HEAD')return new Response(null,{headers});
   const data=await get('SELECT content FROM item_images WHERE id=?',n);if(!data)fail(404,'الصورة غير متاحة');
   return new Response(Buffer.from(data.content,'base64'),{headers});
  }
  if(m==='GET'&&(a=match(/^\/api\/avatars\/(\d+)\/([A-Za-z0-9_-]{43})$/))){
   const n=id(a[1]),img=await get("SELECT a.mime,a.content FROM market_avatars a JOIN users u ON u.id=a.user_id WHERE a.user_id=? AND a.version=? AND u.status='active'",n,a[2]);
   if(!img||(u&&u.id!==n&&await blocked(u.id,n)))fail(404,'الصورة غير متاحة');
   return new Response(Buffer.from(img.content,'base64'),{headers:{...security,'Content-Type':img.mime,'Cache-Control':'private, no-cache'}});
  }
  if((a=match(/^\/api\/(favorites|bag)(?:\/(\d+))?$/))){
   requireUser(u);const table=a[1];
   if(m==='GET'&&!a[2])return reply(parse(await all(LIST+` JOIN ${table} f ON f.item_id=i.id WHERE f.user_id=? AND `+ACTIVE+' AND NOT EXISTS(SELECT 1 FROM market_blocks b WHERE (b.user_id=? AND b.blocked_id=i.user_id) OR (b.user_id=i.user_id AND b.blocked_id=?)) ORDER BY i.id DESC',u.id,u.id,u.id)));
   if(a[2]&&['PUT','DELETE'].includes(m)){
    const n=id(a[2]);if(m==='PUT'){const item=await get(LIST+' WHERE i.id=? AND '+ACTIVE,n);if(!item||await blocked(u.id,item.user_id))fail(404,'الإعلان غير متاح');await run(`INSERT OR IGNORE INTO ${table}(user_id,item_id) VALUES(?,?)`,u.id,n)}else await run(`DELETE FROM ${table} WHERE user_id=? AND item_id=?`,u.id,n);return reply({ok:true});
   }
  }
  if(m==='GET'&&p==='/api/conversations'){
   requireUser(u);
   const list=await all(`WITH members AS (SELECT p.*,CASE WHEN p.low_id=? THEN p.high_id ELSE p.low_id END other_id FROM market_pairs p WHERE p.low_id=? OR p.high_id=?)
    SELECT p.id,p.other_id,o.name other_name,o.status other_status,COALESCE(pr.last_seen,0) last_seen,
    (SELECT m.body FROM messages m JOIN conversations c ON c.id=m.conversation_id WHERE MIN(c.buyer_id,c.seller_id)=p.low_id AND MAX(c.buyer_id,c.seller_id)=p.high_id ORDER BY m.id DESC LIMIT 1) last_message,
    (SELECT MAX(m.id) FROM messages m JOIN conversations c ON c.id=m.conversation_id WHERE MIN(c.buyer_id,c.seller_id)=p.low_id AND MAX(c.buyer_id,c.seller_id)=p.high_id) last_id,
    (SELECT COUNT(*) FROM messages m JOIN conversations c ON c.id=m.conversation_id WHERE MIN(c.buyer_id,c.seller_id)=p.low_id AND MAX(c.buyer_id,c.seller_id)=p.high_id AND m.sender_id<>? AND m.read_at IS NULL) unread,
    (SELECT i.title FROM market_pair_items pi JOIN items i ON i.id=pi.item_id WHERE pi.pair_id=p.id ORDER BY pi.added_at DESC,pi.item_id DESC LIMIT 1) item_title,
    EXISTS(SELECT 1 FROM market_blocks b WHERE (b.user_id=? AND b.blocked_id=p.other_id) OR (b.user_id=p.other_id AND b.blocked_id=?)) blocked,
    EXISTS(SELECT 1 FROM market_blocks b WHERE b.user_id=? AND b.blocked_id=p.other_id) blocked_by_me
    FROM members p JOIN users o ON o.id=p.other_id LEFT JOIN market_profiles pr ON pr.user_id=o.id
    LEFT JOIN market_hidden_threads h ON h.user_id=? AND h.pair_id=p.id
    WHERE h.pair_id IS NULL OR COALESCE(last_id,0)>h.through_message
    ORDER BY COALESCE(last_id,0) DESC,p.id DESC LIMIT 300`,u.id,u.id,u.id,u.id,u.id,u.id,u.id,u.id);
   return reply(list.map(t=>({...t,online:t.last_seen>Date.now()-90000})));
  }
  if(m==='POST'&&p==='/api/conversations'){
   requireUser(u);await rate('conversation:'+u.id,30,3600000);const b=await read(),n=id(b.item_id),i=await get(LIST+' WHERE i.id=? AND '+ACTIVE,n);
   if(!i)fail(409,'الإعلان أو حساب البائع غير متاح');if(i.user_id===u.id)fail(400,'لا يمكنك مراسلة نفسك');if(await blocked(u.id,i.user_id))fail(403,'المحادثة غير متاحة');
   const low=Math.min(u.id,i.user_id),high=Math.max(u.id,i.user_id);
   await batch([
    stmt('INSERT OR IGNORE INTO conversations(item_id,buyer_id,seller_id) SELECT ?,?,? WHERE NOT EXISTS(SELECT 1 FROM market_pairs WHERE low_id=? AND high_id=?)',n,u.id,i.user_id,low,high),
    stmt('INSERT OR IGNORE INTO market_pairs(id,low_id,high_id) SELECT MIN(id),?,? FROM conversations WHERE MIN(buyer_id,seller_id)=? AND MAX(buyer_id,seller_id)=? HAVING COUNT(*)>0',low,high,low,high),
    stmt('INSERT OR IGNORE INTO market_pair_items(pair_id,item_id) SELECT id,? FROM market_pairs WHERE low_id=? AND high_id=?',n,low,high)
   ]);
   const pair=await get('SELECT id FROM market_pairs WHERE low_id=? AND high_id=?',low,high);if(!pair)fail(500,'تعذر إنشاء المحادثة');
   await run('DELETE FROM market_hidden_threads WHERE user_id=? AND pair_id=?',u.id,pair.id);
   live([u.id,i.user_id]);return reply({id:pair.id,item_id:n},201);
  }
  if((a=match(/^\/api\/conversations\/(\d+)\/hide$/))&&m==='PUT'){
   const c=await thread(id(a[1]),u);
   await run(`INSERT INTO market_hidden_threads SELECT ?,?,COALESCE(MAX(id),0) FROM messages
    WHERE conversation_id IN (${conversationIds}) ON CONFLICT(user_id,pair_id) DO UPDATE SET through_message=excluded.through_message`,u.id,c.id,...pairWhere(c));
   return reply({ok:true});
  }
  if((a=match(/^\/api\/conversations\/(\d+)\/context$/))&&m==='GET'){
   const c=await thread(id(a[1]),u);const items=await all(`SELECT i.id,i.title,i.status,i.price_fils/1000.0 price,i.user_id,
    CASE WHEN ${VISIBLE} AND ${NOT_BLOCKED} THEN ${COVER} END image_id FROM market_pair_items pi JOIN items i ON i.id=pi.item_id
    JOIN users u ON u.id=i.user_id LEFT JOIN listing_details d ON d.item_id=i.id WHERE pi.pair_id=? ORDER BY pi.added_at DESC,i.id DESC`,u.id,u.id,c.id);
   const other=await get("SELECT name,status FROM users WHERE id=?",c.other_id),pr=await get('SELECT last_seen FROM market_profiles WHERE user_id=?',c.other_id);
   return reply({id:c.id,other_id:c.other_id,items,blocked:!!await blocked(u.id,c.other_id),blocked_by_me:!!await get('SELECT 1 FROM market_blocks WHERE user_id=? AND blocked_id=?',u.id,c.other_id),other_status:other.status,online:(pr?.last_seen||0)>Date.now()-90000});
  }
  if((a=match(/^\/api\/conversations\/(\d+)\/typing$/))){
   const c=await thread(id(a[1]),u);
   if(m==='GET')return reply({typing:!!await get('SELECT 1 FROM market_typing WHERE pair_id=? AND user_id=? AND until>?',c.id,c.other_id,Date.now())});
   if(m==='POST'){
    if(await blocked(u.id,c.other_id))fail(403,'المحادثة غير متاحة');
    await run('INSERT INTO market_typing VALUES(?,?,?) ON CONFLICT(pair_id,user_id) DO UPDATE SET until=excluded.until',c.id,u.id,Date.now()+6000);live([c.other_id]);return reply({ok:true});
   }
  }
  if((a=match(/^\/api\/conversations\/(\d+)\/messages$/))){
   const c=await thread(id(a[1]),u);
   if(m==='GET'){
    const before=url.searchParams.get('before'),rows=await all(`SELECT m.id,m.sender_id,m.body,m.created_at,m.read_at,CASE WHEN mc.message_id IS NULL THEN c.item_id ELSE mc.item_id END item_id,i.title item_title,
     CASE WHEN mi.message_id IS NULL THEN 0 ELSE 1 END has_image
     FROM messages m JOIN conversations c ON c.id=m.conversation_id LEFT JOIN market_message_context mc ON mc.message_id=m.id
     LEFT JOIN items i ON i.id=CASE WHEN mc.message_id IS NULL THEN c.item_id ELSE mc.item_id END LEFT JOIN market_message_images mi ON mi.message_id=m.id
     WHERE m.conversation_id IN (${conversationIds})`+(before?' AND m.id<?':'')+' ORDER BY m.id DESC LIMIT 101',...pairWhere(c),...(before?[id(before)]:[]));
    return reply({messages:rows.slice(0,100).reverse(),hasMore:rows.length>100,typing:!!await get('SELECT 1 FROM market_typing WHERE pair_id=? AND user_id=? AND until>?',c.id,c.other_id,Date.now())});
   }
   if(m==='POST'){
    await rate('message:'+u.id,60,60000);if(await blocked(u.id,c.other_id)||!await get("SELECT id FROM users WHERE id=? AND status='active' AND password_hash IS NOT NULL",c.other_id))fail(409,'المحادثة غير متاحة حالياً');
    const b=await read(),pic=b.image?V.images([b.image])[0]:null,msg=str(b.body|| (pic?'[صورة]':''),'الرسالة',1,2000),item=b.item_id?id(b.item_id):null;
    if(item&&!await get('SELECT 1 FROM market_pair_items WHERE pair_id=? AND item_id=?',c.id,item))fail(403,'الإعلان ليس مرتبطاً بهذه المحادثة');
    const statements=[stmt(`INSERT INTO messages(conversation_id,sender_id,body) SELECT ?,?,?
     WHERE NOT EXISTS (SELECT 1 FROM market_blocks WHERE (user_id=? AND blocked_id=?) OR (user_id=? AND blocked_id=?))
     AND EXISTS (SELECT 1 FROM users WHERE id=? AND status='active' AND password_hash IS NOT NULL)`,c.id,u.id,msg,u.id,c.other_id,c.other_id,u.id,c.other_id),
     stmt('INSERT INTO market_message_context(message_id,item_id) SELECT last_insert_rowid(),? WHERE changes()>0',item)];
    if(pic)statements.push(stmt('INSERT INTO market_message_images(message_id,mime,content) SELECT last_insert_rowid(),?,? WHERE changes()>0',pic.mime,pic.content.toString('base64')));
    const results=await batch(statements);const key=results[0].meta.last_row_id;
    if(!results[0].meta.changes)fail(409,'المحادثة غير متاحة حالياً');
    await run('DELETE FROM market_typing WHERE pair_id=? AND user_id=?',c.id,u.id);
    back(note(c.other_id,'message','رسالة جديدة',u.name,null,c.id));live([u.id,c.other_id]);return reply({id:key},201);
   }
  }
  if(m==='GET'&&(a=match(/^\/api\/message-images\/(\d+)$/))){
   requireUser(u);const pic=await get(`SELECT x.mime,x.content FROM market_message_images x JOIN messages m ON m.id=x.message_id JOIN conversations c ON c.id=m.conversation_id WHERE m.id=? AND (c.buyer_id=? OR c.seller_id=?)`,id(a[1]),u.id,u.id);
   if(!pic)fail(404,'الصورة غير متاحة');return new Response(Buffer.from(pic.content,'base64'),{headers:{...security,'Content-Type':pic.mime,'Cache-Control':'private, no-store'}});
  }
  if(m==='POST'&&(a=match(/^\/api\/conversations\/(\d+)\/read$/))){
   const c=await thread(id(a[1]),u),b=await read(),last=id(b.last_id);
   const changed=await run('UPDATE messages SET read_at='+DATE+' WHERE conversation_id IN ('+conversationIds+') AND id<=? AND sender_id<>? AND read_at IS NULL',...pairWhere(c),last,u.id);
   if(changed.changes){await run('UPDATE market_notifications SET read_at=CURRENT_TIMESTAMP WHERE user_id=? AND thread_id=? AND kind=\'message\' AND read_at IS NULL',u.id,c.id);live([c.other_id])}return reply({ok:true});
  }
  if(m==='POST'&&p==='/api/reports'){
   requireUser(u);await rate('report:'+u.id,8,3600000);const b=await read(),n=b.item_id?id(b.item_id):null;if(n)await findItem(n);
   const pair=b.pair_id?await thread(id(b.pair_id),u):null,target=pair?pair.other_id:b.reported_user?id(b.reported_user):null;
   if(target&&(!await get('SELECT 1 FROM users WHERE id=?',target)||target===u.id))fail(400,'المستخدم غير صالح');
   const result=await batch([stmt('INSERT INTO reports(user_id,item_id,subject,body) VALUES(?,?,?,?)',u.id,n,str(b.subject,'الموضوع',2,120),str(b.body,'التفاصيل',3,2000)),stmt('INSERT INTO market_report_context(report_id,reported_user,pair_id) VALUES(last_insert_rowid(),?,?)',target,pair?.id||null)]);
   return reply({id:result[0].meta.last_row_id},201);
  }
  if(p.startsWith('/api/admin/')){
   requireUser(u);const owner=u.role==='admin';
   if(!owner&&(!u.moderator||!['/api/admin/stats','/api/admin/items','/api/admin/reports'].some(x=>p===x||p.startsWith(x+'/'))))fail(403,'هذه الصلاحية للإدارة فقط');
   if(m==='GET'&&p==='/api/admin/oauth-connectivity'){
    requireAdmin(u);await rate('oauth-diagnostic:'+u.id,1,60000);return reply(await googleConnectivity(env));
   }
   if(m==='GET'&&p==='/api/admin/stats')return reply(await get(`SELECT
    (SELECT COUNT(*) FROM users) users,
    (SELECT COUNT(*) FROM items i JOIN users u ON u.id=i.user_id LEFT JOIN listing_details d ON d.item_id=i.id WHERE ${ACTIVE}) items,
    (SELECT COUNT(*) FROM items WHERE status='sold') sold,
    (SELECT COUNT(*) FROM messages) messages,(SELECT COUNT(*) FROM reports WHERE status='new') reports,
    (SELECT COUNT(*) FROM items i JOIN listing_details d ON d.item_id=i.id WHERE i.status='active' AND d.review='pending') pending,
    (SELECT COUNT(*) FROM market_visits WHERE day=date('now','+3 hours')) visitors,
    (SELECT COUNT(*) FROM market_views WHERE day=date('now','+3 hours')) views,
    (SELECT COUNT(*) FROM market_promotions WHERE status='pending') promotions`));
   if(m==='GET'&&p==='/api/admin/users'){
    const q=str(url.searchParams.get('q')??'','البحث',0,120);
    return reply(await all(`SELECT u.id,u.name,CASE WHEN u.phone LIKE 'oauth:%' THEN NULL ELSE u.phone END phone,u.email,u.location,u.role,u.status,u.created_at,u.password_hash IS NULL needs_reset,COALESCE(p.verified,0) verified,COALESCE(p.phone_verified,0) phone_verified,COALESCE(p.moderator,0) moderator,
     (SELECT COUNT(*) FROM items WHERE user_id=u.id AND status<>'deleted') items_count,(SELECT COUNT(*) FROM market_report_context WHERE reported_user=u.id) reports_count FROM users u LEFT JOIN market_profiles p ON p.user_id=u.id
     WHERE (?='' OR instr(lower(u.name),lower(?))>0 OR instr(COALESCE(u.email,''),lower(?))>0 OR (u.phone NOT LIKE 'oauth:%' AND instr(u.phone,?)>0)) ORDER BY u.id DESC LIMIT 200`,q,q,q,q));
   }
   if(m==='GET'&&p==='/api/admin/items')return reply(parse(await all(LIST+" ORDER BY CASE WHEN d.review='pending' THEN 0 ELSE 1 END,i.id DESC LIMIT 500")));
   if(m==='GET'&&p==='/api/admin/reports')return reply(await all(`SELECT r.*,u.name user_name,CASE WHEN u.phone LIKE 'oauth:%' THEN NULL ELSE u.phone END user_phone,i.title item_title,x.reported_user,x.pair_id,t.name reported_name FROM reports r JOIN users u ON u.id=r.user_id LEFT JOIN items i ON i.id=r.item_id LEFT JOIN market_report_context x ON x.report_id=r.id LEFT JOIN users t ON t.id=x.reported_user ORDER BY r.id DESC LIMIT 500`));
   if(m==='GET'&&p==='/api/admin/audit')return reply(await all('SELECT a.*,u.name actor_name FROM audit a JOIN users u ON u.id=a.actor_id ORDER BY a.id DESC LIMIT 200'));
   if(m==='GET'&&p==='/api/admin/analytics')return reply({
    daily:await all("SELECT day,COUNT(*) visitors FROM market_visits WHERE day>=date('now','-30 days') GROUP BY day ORDER BY day DESC"),
    popular:await all("SELECT i.id,i.title,i.category,COUNT(*) views FROM market_views v JOIN items i ON i.id=v.item_id GROUP BY v.item_id ORDER BY views DESC LIMIT 20"),
    flagged:await all("SELECT i.id,i.title,i.user_id,COUNT(*) duplicates FROM items i JOIN items j ON j.user_id=i.user_id AND lower(j.title)=lower(i.title) AND j.status<>'deleted' WHERE i.status<>'deleted' GROUP BY i.id HAVING COUNT(*)>1 ORDER BY duplicates DESC LIMIT 50")
   });
   if(m==='GET'&&p==='/api/admin/categories')return reply(await categoryTree(false));
   if(m==='POST'&&p==='/api/admin/categories'){
    const b=await read(),name=str(b.name,'اسم القسم',2,80),active=b.active===false?0:1;
    const edits=[stmt('INSERT INTO market_categories(name,active) VALUES(?,?) ON CONFLICT(name) DO UPDATE SET active=excluded.active',name,active)];
    if(b.parent!==undefined){
     const parent=str(b.parent,'القسم الرئيسي',0,80);
     if(parent){
      if(name===parent||!await get('SELECT c.name FROM market_categories c LEFT JOIN market_category_parents p ON p.name=c.name WHERE c.name=? AND p.name IS NULL',parent)||await get('SELECT 1 FROM market_category_parents WHERE parent_name=?',name))fail(400,'اختاري قسماً رئيسياً صالحاً');
      edits.push(stmt('INSERT INTO market_category_parents VALUES(?,?) ON CONFLICT(name) DO UPDATE SET parent_name=excluded.parent_name',name,parent));
     }else edits.push(stmt('DELETE FROM market_category_parents WHERE name=?',name));
    }
    await batch([...edits,audit(u,'category_updated',0)]);return reply({ok:true});
   }
   if(m==='GET'&&p==='/api/admin/locations')return reply({governorates:await governorates(false),cities:await all('SELECT code,name,active FROM market_cities ORDER BY name')});
   if(m==='PUT'&&p==='/api/admin/locations'){
    const b=await read(),code=str(b.code,'المحافظة',1,24),active=b.active===false?0:1;
    if(!await get('SELECT 1 FROM market_governorates WHERE code=?',code))fail(400,'المحافظة غير صالحة');
    const edit=b.city?stmt('INSERT INTO market_cities VALUES(?,?,?) ON CONFLICT(code,name) DO UPDATE SET active=excluded.active',code,str(b.city,'المدينة',2,80),active):stmt('UPDATE market_governorates SET active=? WHERE code=?',active,code);
    await batch([edit,audit(u,b.city?'city_updated':'governorate_updated',0)]);return reply({ok:true});
   }
   if(m==='GET'&&p==='/api/admin/settings'){
    const service=capabilities(env),usage=await get('SELECT media_bytes FROM market_storage_budget WHERE id=1');
    return reply({review_required:(await get("SELECT value FROM market_settings WHERE key='review_required'"))?.value==='1',services:{...service,push:!!service.push,turnstile:!!(env.TURNSTILE_SITE_KEY&&env.TURNSTILE_SECRET)},media_bytes:usage.media_bytes,media_limit:314572800});
   }
   if(m==='PUT'&&p==='/api/admin/settings'){
    const b=await read();await batch([stmt("INSERT INTO market_settings VALUES('review_required',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",b.review_required===true?'1':'0'),audit(u,'review_settings',0)]);return reply({ok:true});
   }
   if(m==='POST'&&p==='/api/admin/announce'){
    const b=await read(),title=str(b.title,'العنوان',2,100),body=str(b.body??'','الرسالة',0,500);
    await rate('announcement:'+u.id,5,3600000);await run("INSERT INTO market_notifications(user_id,kind,title,body) SELECT id,'announcement',?,? FROM users WHERE status='active'",title,body);await run('INSERT INTO audit(actor_id,action,target_id) VALUES(?,?,0)',u.id,'announcement');return reply({ok:true});
   }
   if(m==='GET'&&p==='/api/admin/promotions')return reply(await all('SELECT p.*,i.title,u.name FROM market_promotions p JOIN items i ON i.id=p.item_id JOIN users u ON u.id=p.user_id ORDER BY p.id DESC LIMIT 200'));
   if(m==='PATCH'&&(a=match(/^\/api\/admin\/promotions\/(\d+)$/))){
    const n=id(a[1]),b=await read(),promo=await get("SELECT * FROM market_promotions WHERE id=? AND status='pending'",n);
    if(!promo||!['approved','rejected'].includes(b.status))fail(400,'طلب غير صالح');
    const result=await batch([stmt("UPDATE market_promotions SET status=? WHERE id=? AND status='pending'",b.status,n),...(b.status==='approved'?[stmt('UPDATE listing_details SET promoted_until=? WHERE item_id=?',Date.now()+promo.days*86400000,promo.item_id)]:[]),audit(u,'promotion_'+b.status,n)]);
    if(!result[0].meta.changes)fail(409,'تمت مراجعة الطلب');back(note(promo.user_id,'promotion',b.status==='approved'?'تم تمييز إعلانك':'لم يتم قبول طلب التمييز','',promo.item_id));return reply({ok:true});
   }
   if(m==='PATCH'&&(a=match(/^\/api\/admin\/users\/(\d+)$/))){
    const n=id(a[1]),b=await read(),target=await get('SELECT * FROM users WHERE id=?',n);
    if(!target)fail(404,'الحساب غير موجود');if(target.role==='admin')fail(403,'حساب الإدارة محمي');
    if(b.status!==undefined){
     if(!['active','suspended'].includes(b.status))fail(400,'حالة غير صالحة');
     await batch([stmt("UPDATE users SET status=? WHERE id=? AND role<>'admin'",b.status,n),...(b.status==='suspended'?[stmt('DELETE FROM sessions WHERE user_id=?',n),stmt('DELETE FROM market_push WHERE user_id=?',n)]:[]),audit(u,'user_'+b.status,n)]);live([n]);
    }else if(typeof b.verified==='boolean')await batch([stmt('INSERT INTO market_profiles(user_id,verified) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET verified=excluded.verified',n,b.verified?1:0),audit(u,b.verified?'user_verified':'user_unverified',n)]);
    else if(typeof b.moderator==='boolean')await batch([stmt('INSERT INTO market_profiles(user_id,moderator) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET moderator=excluded.moderator',n,b.moderator?1:0),audit(u,b.moderator?'moderator_granted':'moderator_removed',n)]);
    else fail(400,'إجراء غير صالح');return reply({ok:true});
   }
   if(m==='PATCH'&&(a=match(/^\/api\/admin\/items\/(\d+)\/review$/))){
    const n=id(a[1]),b=await read(),item=await findItem(n);if(!['approved','rejected'].includes(b.review)||item.status==='deleted')fail(400,'حالة المراجعة غير صالحة');
    await batch([stmt('UPDATE listing_details SET review=?,review_note=? WHERE item_id=?',b.review,b.review==='approved'?'':str(b.note??'','ملاحظة',0,300),n),audit(u,'review_'+b.review,n)]);
    back(note(item.user_id,'review',b.review==='approved'?'تمت الموافقة على إعلانك':'إعلانك يحتاج تعديلاً',b.note||'',n));
    if(b.review==='approved'){back(announceListing(n));back(priceChange(n,item.price_fils))}return reply({ok:true});
   }
   if(m==='PATCH'&&(a=match(/^\/api\/admin\/items\/(\d+)$/))){
    const n=id(a[1]),b=await read(),target=await findItem(n);
    if(!['active','hidden','deleted'].includes(b.status)||target.status==='deleted'||(b.status==='active'&&target.status!=='hidden')||(b.status==='hidden'&&target.status!=='active'))fail(400,'حالة غير صالحة');
    await batch([stmt('UPDATE items SET status=? WHERE id=? AND status=?',b.status,n,target.status),audit(u,'item_'+b.status,n)]);return reply({ok:true});
   }
   if(m==='PATCH'&&(a=match(/^\/api\/admin\/reports\/(\d+)$/))){
    const n=id(a[1]);if(!await get('SELECT id FROM reports WHERE id=?',n))fail(404,'البلاغ غير موجود');
    await batch([stmt("UPDATE reports SET status='closed' WHERE id=?",n),audit(u,'report_closed',n)]);return reply({ok:true});
   }
  }
  fail(404,'المسار غير موجود');
 }catch(e){if(String(e.message).includes('media_budget'))return reply({error:'توقّف رفع الصور مؤقتاً لحماية سعة التخزين المتاحة'},507);if(!e.status)console.error('Request failed:',e.message);return reply({error:e.status?e.message:'حدث خطأ في الخادم، حاول مجدداً'},e.status||500)}
}
export default {fetch:handle,async scheduled(event,env){await env.DB.batch([env.DB.prepare('DELETE FROM sessions WHERE expires<?').bind(Date.now()),env.DB.prepare('DELETE FROM rate_limits WHERE until<?').bind(Date.now()),env.DB.prepare('DELETE FROM market_oauth_states WHERE expires<?').bind(Date.now()),env.DB.prepare('DELETE FROM market_typing WHERE until<?').bind(Date.now()),env.DB.prepare("DELETE FROM market_visits WHERE day<date('now','-90 days')"),env.DB.prepare("DELETE FROM market_notifications WHERE read_at IS NOT NULL AND created_at<datetime('now','-90 days')")])}};
