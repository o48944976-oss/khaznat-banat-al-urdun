import {Buffer} from 'node:buffer';
import {ASSETS} from './assets.mjs';
import {validation as V} from './validation.mjs';
const {fail,str,id}=V;
const LIST=`SELECT i.id,i.user_id,i.title,i.description,i.price_fils,i.location,i.category,i.size,i.condition,i.status,i.created_at,u.name seller_name,u.status seller_status,
 (SELECT json_group_array(id) FROM (SELECT id FROM item_images WHERE item_id=i.id ORDER BY position)) image_ids FROM items i JOIN users u ON u.id=i.user_id`;
const ACTIVE="i.status='active' AND u.status='active'";
const DATE="strftime('%Y-%m-%dT%H:%M:%fZ','now')";
const parse=rows=>rows.map(r=>({...r,price:r.price_fils/1000,image_ids:JSON.parse(r.image_ids||'[]')}));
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
const publicUser=u=>({id:u.id,name:u.name,phone:u.phone,email:u.email,location:u.location,role:u.role});
const security={'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer','Permissions-Policy':'camera=(), microphone=(), geolocation=()','Content-Security-Policy':"default-src 'self'; img-src 'self' data: blob:; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'",'Strict-Transport-Security':'max-age=31536000'};
async function handle(req,env){
 const db=env.DB,stmt=(sql,...p)=>db.prepare(sql).bind(...p),get=(sql,...p)=>stmt(sql,...p).first(),all=async(sql,...p)=>(await stmt(sql,...p).all()).results,run=async(sql,...p)=>(await stmt(sql,...p).run()).meta,batch=statements=>db.batch(statements);
 let cookie;
 const reply=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{...security,'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...(cookie?{'Set-Cookie':cookie}:{})}});
 const token=/(?:^|;\s*)khazna_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.get('Cookie')||'')?.[1];
 const cookieValue=(value,maxAge)=>'khazna_session='+value+'; Path=/; HttpOnly; SameSite=Strict; Secure; Max-Age='+maxAge;
 async function identify(){if(!token)return null;return get("SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.hash=? AND s.expires>? AND u.status='active' AND u.password_hash IS NOT NULL",await digest(token),Date.now())}
 async function newSession(userId){const t=bytes(32).toString('hex');await run('INSERT INTO sessions VALUES (?,?,?)',await digest(t),userId,Date.now()+LIFE);cookie=cookieValue(t,LIFE/1000)}
 async function logout(){if(token)await run('DELETE FROM sessions WHERE hash=?',await digest(token));cookie=cookieValue('',0)}
 async function rate(key,max,period){
  const h=await digest(key),now=Date.now(),r=await get('INSERT INTO rate_limits(key,hits,until) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET hits=CASE WHEN until<? THEN 1 ELSE hits+1 END,until=CASE WHEN until<? THEN excluded.until ELSE until END RETURNING hits',h,now+period,now,now);
  if(r.hits>max)fail(429,'محاولات كثيرة، انتظر قليلاً ثم حاول مجدداً');
 }
 function requireUser(u){if(!u)fail(401,'سجّل الدخول أولاً');return u}
 function requireAdmin(u){requireUser(u);if(u.role!=='admin')fail(403,'هذه الصلاحية للإدارة فقط')}
 async function findItem(n){const i=await get('SELECT * FROM items WHERE id=?',n);if(!i)fail(404,'الإعلان غير موجود');return i}
 async function thread(n,u){requireUser(u);const c=await get('SELECT * FROM conversations WHERE id=? AND (buyer_id=? OR seller_id=?)',n,u.id,u.id);if(!c)fail(404,'المحادثة غير موجودة');return c}
 const audit=(u,action,target)=>stmt('INSERT INTO audit(actor_id,action,target_id) VALUES(?,?,?)',u.id,action,target);
 const addImages=(n,pics)=>pics.map((img,j)=>stmt('INSERT INTO item_images(item_id,mime,content,position) VALUES(?,?,?,?)',n,img.mime,img.content.toString('base64'),j));
 try{
  const url=new URL(req.url),p=url.pathname,m=req.method,ip=req.headers.get('CF-Connecting-IP')||'unknown',match=r=>p.match(r);
  if(!p.startsWith('/api/')){
   if(!['GET','HEAD'].includes(m))fail(405,'طلب غير مدعوم');
   const file=Object.hasOwn(ASSETS,p)?ASSETS[p]:null;if(!file)fail(404,'الصفحة غير موجودة');
   return new Response(m==='HEAD'?null:file.body,{headers:{...security,'Content-Type':file.type,'Cache-Control':'no-cache'}});
  }
  if(!['GET','HEAD'].includes(m)){
   const origin=req.headers.get('Origin');if((origin&&origin!==url.origin)||req.headers.get('Sec-Fetch-Site')==='cross-site')fail(403,'مصدر الطلب غير مسموح');
  }
  const u=await identify();
  async function read(){
   const limit=(p==='/api/items'||/^\/api\/items\/\d+$/.test(p))&&['POST','PUT'].includes(m)?6*1024*1024:48*1024;
   if(!String(req.headers.get('Content-Type')||'').startsWith('application/json'))fail(415,'نوع الطلب غير مدعوم');
   if(Number(req.headers.get('Content-Length'))>limit)fail(413,'حجم الطلب كبير جداً');
   let total=0;const chunks=[];if(!req.body)fail(400,'بيانات الطلب غير صالحة');
   const reader=req.body.getReader();while(true){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>limit){await reader.cancel();fail(413,'حجم الطلب كبير جداً')}chunks.push(value)}
   let v;try{v=JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{fail(400,'بيانات الطلب غير صالحة')}
   if(!v||typeof v!=='object'||Array.isArray(v))fail(400,'بيانات الطلب غير صالحة');
   if(u&&!await identify())fail(401,'انتهت الجلسة');return v;
  }
  if(m==='GET'&&p==='/api/health'){await get('SELECT 1');return reply({ok:true})}
  if(m==='GET'&&p==='/api/me')return reply({user:u?publicUser(u):null});
  if(m==='POST'&&p==='/api/register'){
   await rate('register:'+ip,8,900000);const b=await read(),ph=V.phone(b.phone),em=V.email(b.email),name=str(b.name,'الاسم',2,60),pw=V.password(b.password);
   if(await get('SELECT id FROM users WHERE phone=? OR email=?',ph,em))fail(409,'رقم الهاتف أو البريد الإلكتروني مستخدم');
   const hashed=await hashPassword(pw);let key;
   try{key=(await run('INSERT INTO users(phone,email,name,location,password_hash) VALUES(?,?,?,?,?)',ph,em,name,str(b.location??'','المدينة',0,80),hashed)).last_row_id}catch(e){if(String(e.message).includes('UNIQUE'))fail(409,'رقم الهاتف أو البريد الإلكتروني مستخدم');throw e}
   await newSession(key);return reply({user:publicUser(await get('SELECT * FROM users WHERE id=?',key))},201);
  }
  if(m==='POST'&&p==='/api/login'){
   await rate('login:'+ip,15,900000);const b=await read(),ident=str(b.identifier,'رقم الهاتف أو البريد',3,254),key=ident.includes('@')?ident.toLowerCase():V.phone(ident);
   await rate('login-account:'+key,8,900000);const row=await get('SELECT * FROM users WHERE phone=? OR email=?',key,key);
   if(!await verifyPassword(b.password,row?.password_hash)||row?.status!=='active')fail(401,'بيانات الدخول غير صحيحة أو الحساب يحتاج مراجعة الإدارة');
   if(!await get("SELECT id FROM users WHERE id=? AND password_hash=? AND status='active'",row.id,row.password_hash))fail(401,'الحساب غير متاح');
   await logout();await newSession(row.id);return reply({user:publicUser(row)});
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
   requireUser(u);const b=await read();await run('UPDATE users SET name=?,location=? WHERE id=?',str(b.name,'الاسم',2,60),str(b.location??'','المدينة',0,80),u.id);return reply({user:publicUser(await get('SELECT * FROM users WHERE id=?',u.id))});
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
   if(q){where+=' AND (instr(i.title,?)>0 OR instr(i.description,?)>0 OR instr(i.size,?)>0)';params.push(q,q,q)}
   if(cat){if(!V.categories.includes(cat))fail(400,'القسم غير صالح');where+=' AND i.category=?';params.push(cat)}
   if(loc){where+=' AND instr(i.location,?)>0';params.push(loc)}
   const order=sort==='cheap'?'i.price_fils ASC,i.id DESC':sort==='expensive'?'i.price_fils DESC,i.id DESC':'i.id DESC';
   const total=(await get('SELECT COUNT(*) count FROM items i JOIN users u ON u.id=i.user_id WHERE '+where,...params)).count;
   return reply({items:parse(await all(LIST+' WHERE '+where+' ORDER BY '+order+' LIMIT 24 OFFSET ?',...params,(page-1)*24)),total,page});
  }
  if(m==='GET'&&p==='/api/my-items'){requireUser(u);return reply(parse(await all(LIST+" WHERE i.user_id=? AND i.status<>'deleted' ORDER BY i.id DESC",u.id)))}
  if(m==='POST'&&p==='/api/items'){
   requireUser(u);await rate('item:'+u.id,20,3600000);const b=await read(),values=V.listing(b),pics=V.images(b.images),key=crypto.randomUUID();
   const rows=await batch([stmt('INSERT INTO items(user_id,title,description,price_fils,location,category,size,condition,publish_key) VALUES(?,?,?,?,?,?,?,?,?)',u.id,...values,key),...pics.map((img,j)=>stmt('INSERT INTO item_images(item_id,mime,content,position) SELECT id,?,?,? FROM items WHERE publish_key=?',img.mime,img.content.toString('base64'),j,key))]);return reply({id:rows[0].meta.last_row_id},201);
  }
  let a;
  if((a=match(/^\/api\/items\/(\d+)$/))){
   const n=id(a[1]),i=await findItem(n);
   if(m==='GET'){
    const row=await get(LIST+' WHERE i.id=?',n);
    if((i.status!=='active'||row.seller_status!=='active')&&u?.id!==i.user_id&&u?.role!=='admin')fail(404,'الإعلان غير متاح');
    return reply(parse([row])[0]);
   }
   requireUser(u);if(u.id!==i.user_id)fail(403,'فقط صاحب الإعلان يستطيع تعديله');
   if(['hidden','deleted'].includes(i.status))fail(403,'الإعلان غير قابل للتعديل');
   if(m==='PUT'){
    const b=await read(),values=V.listing(b),pics=V.images(b.images,false);
    const key=crypto.randomUUID(),statements=[stmt("UPDATE items SET title=?,description=?,price_fils=?,location=?,category=?,size=?,condition=?,publish_key=? WHERE id=? AND user_id=? AND status NOT IN ('hidden','deleted')",...values,key,n,u.id)];
    if(pics){statements.push(stmt('DELETE FROM item_images WHERE item_id=? AND EXISTS(SELECT 1 FROM items WHERE id=? AND publish_key=?)',n,n,key),...pics.map((img,j)=>stmt('INSERT INTO item_images(item_id,mime,content,position) SELECT id,?,?,? FROM items WHERE id=? AND publish_key=?',img.mime,img.content.toString('base64'),j,n,key)))}
    const results=await batch(statements);if(!results[0].meta.changes)fail(403,'الإعلان غير قابل للتعديل');return reply({ok:true});
   }
   if(m==='DELETE'){await run("UPDATE items SET status='deleted' WHERE id=? AND user_id=? AND status NOT IN ('hidden','deleted')",n,u.id);return reply({ok:true})}
  }
  if(m==='PATCH'&&(a=match(/^\/api\/items\/(\d+)\/status$/))){
   requireUser(u);const n=id(a[1]),i=await findItem(n);if(u.id!==i.user_id||['hidden','deleted'].includes(i.status))fail(403,'لا تملك صلاحية تعديل الإعلان');
   const b=await read();if(!['active','sold'].includes(b.status))fail(400,'حالة غير صالحة');
   if(!(await run("UPDATE items SET status=? WHERE id=? AND user_id=? AND status NOT IN ('hidden','deleted')",b.status,n,u.id)).changes)fail(403,'الإعلان غير قابل للتعديل');return reply({ok:true});
  }
  if(m==='GET'&&(a=match(/^\/api\/images\/(\d+)$/))){
   const img=await get(`SELECT x.mime,x.content,i.status,i.user_id,u.status seller_status FROM item_images x JOIN items i ON i.id=x.item_id JOIN users u ON u.id=i.user_id WHERE x.id=?`,id(a[1]));
   if(!img||((img.status!=='active'||img.seller_status!=='active')&&u?.id!==img.user_id&&u?.role!=='admin'))fail(404,'الصورة غير متاحة');
   return new Response(Buffer.from(img.content,'base64'),{headers:{...security,'Content-Type':img.mime,'Cache-Control':'private, no-cache'}});
  }
  if((a=match(/^\/api\/(favorites|bag)(?:\/(\d+))?$/))){
   requireUser(u);const table=a[1];
   if(m==='GET'&&!a[2])return reply(parse(await all(LIST+` JOIN ${table} f ON f.item_id=i.id WHERE f.user_id=? AND `+ACTIVE+' ORDER BY i.id DESC',u.id)));
   if(a[2]&&['PUT','DELETE'].includes(m)){
    const n=id(a[2]);if(m==='PUT'){if(!await get(LIST+' WHERE i.id=? AND '+ACTIVE,n))fail(404,'الإعلان غير متاح');await run(`INSERT OR IGNORE INTO ${table}(user_id,item_id) VALUES(?,?)`,u.id,n)}else await run(`DELETE FROM ${table} WHERE user_id=? AND item_id=?`,u.id,n);return reply({ok:true});
   }
  }
  if(m==='GET'&&p==='/api/conversations'){
   requireUser(u);return reply(await all(`SELECT c.id,c.item_id,c.buyer_id,c.seller_id,i.title item_title,i.status item_status,
     CASE WHEN c.buyer_id=? THEN s.name ELSE b.name END other_name,
     CASE WHEN c.buyer_id=? THEN s.status ELSE b.status END other_status,
     (SELECT body FROM messages WHERE conversation_id=c.id ORDER BY id DESC LIMIT 1) last_message,
     (SELECT created_at FROM messages WHERE conversation_id=c.id ORDER BY id DESC LIMIT 1) last_at,
     (SELECT COUNT(*) FROM messages WHERE conversation_id=c.id AND sender_id<>? AND read_at IS NULL) unread
     FROM conversations c JOIN items i ON i.id=c.item_id JOIN users b ON b.id=c.buyer_id JOIN users s ON s.id=c.seller_id
     WHERE c.buyer_id=? OR c.seller_id=? ORDER BY COALESCE((SELECT MAX(id) FROM messages WHERE conversation_id=c.id),0) DESC,c.id DESC`,u.id,u.id,u.id,u.id,u.id));
  }
  if(m==='POST'&&p==='/api/conversations'){
   requireUser(u);await rate('conversation:'+u.id,30,3600000);const b=await read(),n=id(b.item_id),i=await findItem(n);
   if(i.user_id===u.id)fail(400,'لا يمكنك مراسلة نفسك');
   if(i.status!=='active'||!await get("SELECT id FROM users WHERE id=? AND status='active' AND password_hash IS NOT NULL",i.user_id))fail(409,'الإعلان أو حساب البائع غير متاح');
   await run('INSERT OR IGNORE INTO conversations(item_id,buyer_id,seller_id) VALUES(?,?,?)',n,u.id,i.user_id);
   return reply({id:(await get('SELECT id FROM conversations WHERE item_id=? AND buyer_id=? AND seller_id=?',n,u.id,i.user_id)).id},201);
  }
  if((a=match(/^\/api\/conversations\/(\d+)\/messages$/))){
   const n=id(a[1]),c=await thread(n,u);
   if(m==='GET'){
    const before=url.searchParams.get('before'),rows=await all('SELECT id,sender_id,body,created_at,read_at FROM messages WHERE conversation_id=?'+(before?' AND id<?':'')+' ORDER BY id DESC LIMIT 101',n,...(before?[id(before)]:[]));
    return reply({messages:rows.slice(0,100).reverse(),hasMore:rows.length>100});
   }
   if(m==='POST'){
    await rate('message:'+u.id,60,60000);const other=c.buyer_id===u.id?c.seller_id:c.buyer_id;
    if(!await get("SELECT id FROM users WHERE id=? AND status='active' AND password_hash IS NOT NULL",other))fail(409,'الحساب الآخر غير متاح حالياً');
    const b=await read(),msg=str(b.body,'الرسالة',1,2000);const key=(await run('INSERT INTO messages(conversation_id,sender_id,body) VALUES(?,?,?)',n,u.id,msg)).last_row_id;return reply({id:key},201);
   }
  }
  if(m==='POST'&&(a=match(/^\/api\/conversations\/(\d+)\/read$/))){
   const n=id(a[1]);await thread(n,u);const b=await read(),last=id(b.last_id);await run('UPDATE messages SET read_at='+DATE+' WHERE conversation_id=? AND id<=? AND sender_id<>? AND read_at IS NULL',n,last,u.id);return reply({ok:true});
  }
  if(m==='POST'&&p==='/api/reports'){
   requireUser(u);await rate('report:'+u.id,8,3600000);const b=await read(),n=b.item_id?id(b.item_id):null;if(n)await findItem(n);
   const key=await run('INSERT INTO reports(user_id,item_id,subject,body) VALUES(?,?,?,?)',u.id,n,str(b.subject,'الموضوع',2,120),str(b.body,'التفاصيل',3,2000));return reply({id:key.last_row_id},201);
  }
  if(p.startsWith('/api/admin/')){
   requireAdmin(u);
   if(m==='GET'&&p==='/api/admin/stats')return reply({users:(await get('SELECT COUNT(*) n FROM users')).n,items:(await get("SELECT COUNT(*) n FROM items WHERE status='active'")).n,messages:(await get('SELECT COUNT(*) n FROM messages')).n,reports:(await get("SELECT COUNT(*) n FROM reports WHERE status='new'")).n});
   if(m==='GET'&&p==='/api/admin/users')return reply(await all(`SELECT u.id,u.name,u.phone,u.email,u.location,u.role,u.status,u.created_at,u.password_hash IS NULL needs_reset,
     (SELECT COUNT(*) FROM items WHERE user_id=u.id AND status<>'deleted') items_count FROM users u ORDER BY id DESC`));
   if(m==='GET'&&p==='/api/admin/items')return reply(parse(await all(LIST+' ORDER BY i.id DESC')));
   if(m==='GET'&&p==='/api/admin/reports')return reply(await all('SELECT r.*,u.name user_name,u.phone user_phone,i.title item_title FROM reports r JOIN users u ON u.id=r.user_id LEFT JOIN items i ON i.id=r.item_id ORDER BY r.id DESC'));
   if(m==='GET'&&p==='/api/admin/audit')return reply(await all('SELECT a.*,u.name actor_name FROM audit a JOIN users u ON u.id=a.actor_id ORDER BY a.id DESC LIMIT 200'));
   if(m==='PATCH'&&(a=match(/^\/api\/admin\/users\/(\d+)$/))){
    const n=id(a[1]),b=await read(),target=await get('SELECT * FROM users WHERE id=?',n);
    if(!target)fail(404,'الحساب غير موجود');if(target.role==='admin')fail(403,'حساب الإدارة محمي');if(!['active','suspended'].includes(b.status))fail(400,'حالة غير صالحة');
    await batch([stmt("UPDATE users SET status=? WHERE id=? AND role<>'admin'",b.status,n),...(b.status==='suspended'?[stmt('DELETE FROM sessions WHERE user_id=?',n)]:[]),audit(u,'user_'+b.status,n)]);return reply({ok:true});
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
 }catch(e){if(!e.status)console.error('Request failed:',e.message);return reply({error:e.status?e.message:'حدث خطأ في الخادم، حاول مجدداً'},e.status||500)}
}
export default {fetch:handle,async scheduled(event,env){await env.DB.batch([env.DB.prepare('DELETE FROM sessions WHERE expires<?').bind(Date.now()),env.DB.prepare('DELETE FROM rate_limits WHERE until<?').bind(Date.now())])}};
