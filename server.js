'use strict';
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const {createHash,randomBytes}=require('node:crypto');
const digest=x=>createHash('sha256').update(x).digest('hex');
const {openDb,get,all,run,tx,ROOT}=require('./src/db');
const auth=require('./src/auth');
const V=require('./src/validation');
const {fail,str,id}=V;
const LIST=`SELECT i.*,u.name seller_name, u.status seller_status,
 (SELECT json_group_array(id) FROM (SELECT id FROM item_images WHERE item_id=i.id ORDER BY position)) image_ids
 FROM items i JOIN users u ON u.id=i.user_id`;
const ACTIVE="i.status='active' AND u.status='active'";
const DATE="strftime('%Y-%m-%dT%H:%M:%fZ','now')";
const parse=(rows)=>rows.map(r=>({...r,price:r.price_fils/1000,image_ids:JSON.parse(r.image_ids||'[]')}));
const staticFiles={'/':'index.html','/index.html':'index.html','/styles.css':'styles.css','/app.js':'app.js'};
const mime={'html':'text/html; charset=utf-8','css':'text/css; charset=utf-8','js':'text/javascript; charset=utf-8','svg':'image/svg+xml'};
function send(res,status,value){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(value))}
async function body(req,limit){
 if(!String(req.headers['content-type']||'').startsWith('application/json'))fail(415,'نوع الطلب غير مدعوم');
 if(Number(req.headers['content-length'])>limit){req.resume();fail(413,'حجم الطلب كبير جداً')}
 let len=0,parts=[];
 for await(const chunk of req){len+=chunk.length;if(len<=limit)parts.push(chunk)}
 if(len>limit)fail(413,'حجم الطلب كبير جداً');
 let value;try{value=JSON.parse(Buffer.concat(parts).toString('utf8'))}catch{fail(400,'بيانات الطلب غير صالحة')}
 if(!value||typeof value!=='object'||Array.isArray(value))fail(400,'بيانات الطلب غير صالحة');
 return value;
}
function createServer({db=openDb(),secure=process.env.COOKIE_SECURE==='1'}={}){
 const limits=new Map();
 const timer=setInterval(()=>{const now=Date.now();for(const [k,v] of limits)if(v.until<now)limits.delete(k)},60000);timer.unref();
 function rate(key,max,period){
  const now=Date.now(),entry=limits.get(key);
  if(!entry||entry.until<now){if(limits.size>=20000)fail(429,'محاولات كثيرة، حاول لاحقاً');limits.set(key,{until:now+period,count:1});return}
  if(++entry.count>max)fail(429,'محاولات كثيرة، انتظر قليلاً ثم حاول مجدداً');
 }
 function requireUser(u){if(!u)fail(401,'سجّل الدخول أولاً');return u}
 function requireAdmin(u){requireUser(u);if(u.role!=='admin')fail(403,'هذه الصلاحية للإدارة فقط')}
 function findItem(n){const i=get(db,'SELECT * FROM items WHERE id=?',n);if(!i)fail(404,'الإعلان غير موجود');return i}
 function thread(n,u){
  requireUser(u);const c=get(db,'SELECT * FROM conversations WHERE id=? AND (buyer_id=? OR seller_id=?)',n,u.id,u.id);
  if(!c)fail(404,'المحادثة غير موجودة');return c;
 }
 function audit(u,action,target){run(db,'INSERT INTO audit(actor_id,action,target_id) VALUES(?,?,?)',u.id,action,target)}
 function imageList(itemId,images){for(let j=0;j<images.length;j++)run(db,'INSERT INTO item_images(item_id,mime,content,position) VALUES(?,?,?,?)',itemId,images[j].mime,images[j].content,j)}
 const server=http.createServer(async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('X-Frame-Options','DENY');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' data: blob:; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'");
  if(secure)res.setHeader('Strict-Transport-Security','max-age=31536000');
  try{
   const url=new URL(req.url,'http://localhost'), p=url.pathname,m=req.method,ip=req.socket.remoteAddress||'unknown';
   if(!p.startsWith('/api/')){
    if(m!=='GET'&&m!=='HEAD')fail(405,'طلب غير مدعوم');
    const file=staticFiles[p];if(!file)fail(404,'الصفحة غير موجودة');
    res.writeHead(200,{'Content-Type':mime[file.split('.').pop()],'Cache-Control':'no-cache'});
    if(m==='HEAD')return res.end();return fs.createReadStream(path.join(ROOT,'public',file)).pipe(res);
   }
   rate('api:'+ip,600,60000);
   if(!['GET','HEAD'].includes(m)){
    const origin=req.headers.origin;
    const expected=process.env.PUBLIC_ORIGIN||((secure?'https':'http')+'://'+req.headers.host);
    if(origin&&origin!==expected)fail(403,'مصدر الطلب غير مسموح');
    if(req.headers['sec-fetch-site']==='cross-site')fail(403,'مصدر الطلب غير مسموح');
   }
   const u=auth.identify(db,req), reply=(data,status=200)=>send(res,status,data), match=(r)=>p.match(r);
   const read=async()=>{const data=await body(req,(p==='/api/items'||/^\/api\/items\/\d+$/.test(p))&&['POST','PUT'].includes(m)?24*1024*1024:48*1024);if(u&&!auth.identify(db,req))fail(401,'انتهت الجلسة');return data};
   if(m==='GET'&&p==='/api/health'){get(db,'SELECT 1');return reply({ok:true})}
   if(m==='GET'&&p==='/api/me')return reply({user:u?auth.publicUser(u):null});
   if(m==='POST'&&p==='/api/register'){
    rate('register:'+ip,8,15*60000);const b=await read(),ph=V.phone(b.phone),em=V.email(b.email),name=str(b.name,'الاسم',2,60),pw=V.password(b.password);
    if(get(db,'SELECT id FROM users WHERE phone=? OR email=?',ph,em))fail(409,'رقم الهاتف أو البريد الإلكتروني مستخدم');
    const hashed=await auth.hashPassword(pw);
    let key;try{key=Number(run(db,'INSERT INTO users(phone,email,name,location,password_hash) VALUES(?,?,?,?,?)',ph,em,name,str(b.location??'','المدينة',0,80),hashed).lastInsertRowid)}catch(e){if(e.errcode===2067||String(e.message).includes('UNIQUE'))fail(409,'رقم الهاتف أو البريد الإلكتروني مستخدم');throw e}
    auth.session(db,res,key,secure);return reply({user:auth.publicUser(get(db,'SELECT * FROM users WHERE id=?',key))},201);
   }
   if(m==='POST'&&p==='/api/login'){
    rate('login:'+ip,15,15*60000);const b=await read(),ident=str(b.identifier,'رقم الهاتف أو البريد',3,254);
    const key=ident.includes('@')?ident.toLowerCase():V.phone(ident);
    rate('login-account:'+key,8,15*60000);
    const row=get(db,'SELECT * FROM users WHERE phone=? OR email=?',key,key);
    const ok=await auth.verifyPassword(b.password,row?.password_hash);
    if(!ok||row.status!=='active')fail(401,'بيانات الدخول غير صحيحة أو الحساب يحتاج مراجعة الإدارة');
    if(!get(db,"SELECT id FROM users WHERE id=? AND password_hash=? AND status='active'",row.id,row.password_hash))fail(401,'بيانات الدخول غير صحيحة أو الحساب غير متاح');
    auth.logout(db,req,res,secure);auth.session(db,res,row.id,secure);return reply({user:auth.publicUser(row)});
   }
   if(m==='POST'&&p==='/api/recovery-code'){
    requireUser(u);rate('recovery-create:'+u.id,5,15*60000);const b=await read();
    if(!await auth.verifyPassword(b.password,u.password_hash))fail(400,'كلمة المرور الحالية غير صحيحة');
    if(!auth.identify(db,req))fail(401,'انتهت الجلسة');
    const code=randomBytes(24).toString('base64url');
    run(db,'INSERT INTO recovery_codes(user_id,hash) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET hash=excluded.hash,created_at=CURRENT_TIMESTAMP',u.id,digest(code));
    return reply({code});
   }
   if(m==='POST'&&p==='/api/forgot-password'){
    rate('recovery:'+ip,8,15*60000);const b=await read(),pn=V.phone(b.phone),pw=V.password(b.newPassword),code=str(b.code,'رمز الاستعادة',32,32);
    const found=get(db,"SELECT u.id,r.hash FROM users u JOIN recovery_codes r ON r.user_id=u.id WHERE u.phone=? AND u.status='active' AND r.hash=?",pn,digest(code));
    if(!found)fail(400,'رقم الهاتف أو رمز الاستعادة غير صحيح');
    const hashed=await auth.hashPassword(pw);
    tx(db,()=>{if(!run(db,'DELETE FROM recovery_codes WHERE user_id=? AND hash=?',found.id,found.hash).changes)fail(400,'رمز الاستعادة غير صالح');run(db,'UPDATE users SET password_hash=? WHERE id=?',hashed,found.id);run(db,'DELETE FROM sessions WHERE user_id=?',found.id)});
    return reply({ok:true});
   }
   if(m==='POST'&&p==='/api/logout'){auth.logout(db,req,res,secure);return reply({ok:true})}
   if(m==='PUT'&&p==='/api/me'){
    requireUser(u);const b=await read(),name=str(b.name,'الاسم',2,60),loc=str(b.location??'','المدينة',0,80);
    run(db,'UPDATE users SET name=?,location=? WHERE id=?',name,loc,u.id);return reply({user:auth.publicUser(get(db,'SELECT * FROM users WHERE id=?',u.id))});
   }
   if(m==='PUT'&&p==='/api/me/password'){
    requireUser(u);rate('password:'+u.id,5,15*60000);const b=await read(),pw=V.password(b.newPassword);
    if(!await auth.verifyPassword(b.currentPassword,u.password_hash))fail(400,'كلمة المرور الحالية غير صحيحة');
    const hashed=await auth.hashPassword(pw);if(!auth.identify(db,req))fail(401,'انتهت الجلسة');tx(db,()=>{run(db,'UPDATE users SET password_hash=? WHERE id=?',hashed,u.id);run(db,'DELETE FROM sessions WHERE user_id=?',u.id);run(db,'DELETE FROM recovery_codes WHERE user_id=?',u.id);auth.session(db,res,u.id,secure)});return reply({ok:true});
   }
   if(m==='GET'&&p==='/api/items'){
    const q=(url.searchParams.get('q')||'').trim().slice(0,100),cat=url.searchParams.get('category')||'',sort=url.searchParams.get('sort')||'',loc=(url.searchParams.get('location')||'').trim().slice(0,80);
    const page=Math.max(1,Math.min(100000,Number(url.searchParams.get('page'))||1));if(!Number.isInteger(page))fail(400,'صفحة غير صالحة');
    let where=ACTIVE,params=[];
    if(q){where+=' AND (instr(i.title,?)>0 OR instr(i.description,?)>0 OR instr(i.size,?)>0)';params.push(q,q,q)}
    if(cat){if(!V.categories.includes(cat))fail(400,'القسم غير صالح');where+=' AND i.category=?';params.push(cat)}
    if(loc){where+=' AND instr(i.location,?)>0';params.push(loc)}
    const order=sort==='cheap'?'i.price_fils ASC,i.id DESC':sort==='expensive'?'i.price_fils DESC,i.id DESC':'i.id DESC';
    const total=get(db,'SELECT COUNT(*) count FROM items i JOIN users u ON u.id=i.user_id WHERE '+where,...params).count;
    return reply({items:parse(all(db,LIST+' WHERE '+where+' ORDER BY '+order+' LIMIT 24 OFFSET ?',...params,(page-1)*24)),total,page});
   }
   if(m==='GET'&&p==='/api/my-items'){requireUser(u);return reply(parse(all(db,LIST+" WHERE i.user_id=? AND i.status<>'deleted' ORDER BY i.id DESC",u.id)))}
   if(m==='POST'&&p==='/api/items'){
    requireUser(u);rate('item:'+u.id,20,3600000);const b=await read(),values=V.listing(b),pics=V.images(b.images);
    const n=tx(db,()=>{const key=Number(run(db,'INSERT INTO items(user_id,title,description,price_fils,location,category,size,condition) VALUES(?,?,?,?,?,?,?,?)',u.id,...values).lastInsertRowid);imageList(key,pics);return key});
    return reply({id:n},201);
   }
   let a;
   if((a=match(/^\/api\/items\/(\d+)$/))){
    const n=id(a[1]),i=findItem(n);
    if(m==='GET'){
     const row=get(db,LIST+' WHERE i.id=?',n);
     if((i.status!=='active'||row.seller_status!=='active')&&u?.id!==i.user_id&&u?.role!=='admin')fail(404,'الإعلان غير متاح');
     return reply(parse([row])[0]);
    }
    requireUser(u);if(u.id!==i.user_id)fail(403,'فقط صاحب الإعلان يستطيع تعديله');
    if(i.status==='hidden'||i.status==='deleted')fail(403,'الإعلان غير قابل للتعديل');
    if(m==='PUT'){
     const b=await read(),values=V.listing(b),pics=V.images(b.images,false);
     if(['hidden','deleted'].includes(findItem(n).status))fail(403,'الإعلان غير قابل للتعديل');
     tx(db,()=>{run(db,'UPDATE items SET title=?,description=?,price_fils=?,location=?,category=?,size=?,condition=? WHERE id=?',...values,n);if(pics){run(db,'DELETE FROM item_images WHERE item_id=?',n);imageList(n,pics)}});return reply({ok:true});
    }
    if(m==='DELETE'){run(db,"UPDATE items SET status='deleted' WHERE id=?",n);return reply({ok:true})}
   }
   if(m==='PATCH'&&(a=match(/^\/api\/items\/(\d+)\/status$/))){
    requireUser(u);const n=id(a[1]),i=findItem(n);if(u.id!==i.user_id||['hidden','deleted'].includes(i.status))fail(403,'لا تملك صلاحية تعديل الإعلان');
    const b=await read();if(!['active','sold'].includes(b.status))fail(400,'حالة غير صالحة');
    if(['hidden','deleted'].includes(findItem(n).status))fail(403,'الإعلان غير قابل للتعديل');
    run(db,'UPDATE items SET status=? WHERE id=?',b.status,n);return reply({ok:true});
   }
   if(m==='GET'&&(a=match(/^\/api\/images\/(\d+)$/))){
    const img=get(db,`SELECT x.mime,x.content,i.status,i.user_id,u.status seller_status FROM item_images x JOIN items i ON i.id=x.item_id JOIN users u ON u.id=i.user_id WHERE x.id=?`,id(a[1]));
    if(!img||((img.status!=='active'||img.seller_status!=='active')&&u?.id!==img.user_id&&u?.role!=='admin'))fail(404,'الصورة غير متاحة');
    res.writeHead(200,{'Content-Type':img.mime,'Cache-Control':'private, no-cache','Content-Length':img.content.length});return res.end(Buffer.from(img.content));
   }
   if((a=match(/^\/api\/(favorites|bag)(?:\/(\d+))?$/))){
    requireUser(u);const table=a[1];
    if(m==='GET'&&!a[2])return reply(parse(all(db,LIST+` JOIN ${table} f ON f.item_id=i.id WHERE f.user_id=? AND `+ACTIVE+' ORDER BY i.id DESC',u.id)));
    if(a[2]&&['PUT','DELETE'].includes(m)){
     const n=id(a[2]);if(m==='PUT'){if(!get(db,LIST+' WHERE i.id=? AND '+ACTIVE,n))fail(404,'الإعلان غير متاح');run(db,`INSERT OR IGNORE INTO ${table}(user_id,item_id) VALUES(?,?)`,u.id,n)}else run(db,`DELETE FROM ${table} WHERE user_id=? AND item_id=?`,u.id,n);return reply({ok:true});
    }
   }
   if(m==='GET'&&p==='/api/conversations'){
    requireUser(u);return reply(all(db,`SELECT c.id,c.item_id,c.buyer_id,c.seller_id,i.title item_title,i.status item_status,
     CASE WHEN c.buyer_id=? THEN s.name ELSE b.name END other_name,
     CASE WHEN c.buyer_id=? THEN s.status ELSE b.status END other_status,
     (SELECT body FROM messages WHERE conversation_id=c.id ORDER BY id DESC LIMIT 1) last_message,
     (SELECT created_at FROM messages WHERE conversation_id=c.id ORDER BY id DESC LIMIT 1) last_at,
     (SELECT COUNT(*) FROM messages WHERE conversation_id=c.id AND sender_id<>? AND read_at IS NULL) unread
     FROM conversations c JOIN items i ON i.id=c.item_id JOIN users b ON b.id=c.buyer_id JOIN users s ON s.id=c.seller_id
     WHERE c.buyer_id=? OR c.seller_id=? ORDER BY COALESCE((SELECT MAX(id) FROM messages WHERE conversation_id=c.id),0) DESC,c.id DESC`,u.id,u.id,u.id,u.id,u.id));
   }
   if(m==='POST'&&p==='/api/conversations'){
    requireUser(u);rate('conversation:'+u.id,30,3600000);const b=await read(),n=id(b.item_id),i=findItem(n);
    if(i.user_id===u.id)fail(400,'لا يمكنك مراسلة نفسك');
    if(i.status!=='active'||!get(db,"SELECT id FROM users WHERE id=? AND status='active' AND password_hash IS NOT NULL",i.user_id))fail(409,'الإعلان أو حساب البائع غير متاح');
    run(db,'INSERT OR IGNORE INTO conversations(item_id,buyer_id,seller_id) VALUES(?,?,?)',n,u.id,i.user_id);
    return reply({id:get(db,'SELECT id FROM conversations WHERE item_id=? AND buyer_id=? AND seller_id=?',n,u.id,i.user_id).id},201);
   }
   if((a=match(/^\/api\/conversations\/(\d+)\/messages$/))){
    const n=id(a[1]),c=thread(n,u);
    if(m==='GET'){
     const before=url.searchParams.get('before');
     const rows=all(db,'SELECT id,sender_id,body,created_at,read_at FROM messages WHERE conversation_id=?'+(before?' AND id<?':'')+' ORDER BY id DESC LIMIT 101',n,...(before?[id(before)]:[]));
     const hasMore=rows.length>100;return reply({messages:rows.slice(0,100).reverse(),hasMore});
    }
    if(m==='POST'){
     rate('message:'+u.id,60,60000);const other=c.buyer_id===u.id?c.seller_id:c.buyer_id;
     if(!get(db,"SELECT id FROM users WHERE id=? AND status='active' AND password_hash IS NOT NULL",other))fail(409,'الحساب الآخر غير متاح حالياً');
     const b=await read(),msg=str(b.body,'الرسالة',1,2000);if(!auth.identify(db,req))fail(401,'انتهت الجلسة');const key=Number(run(db,'INSERT INTO messages(conversation_id,sender_id,body) VALUES(?,?,?)',n,u.id,msg).lastInsertRowid);return reply({id:key},201);
    }
   }
   if(m==='POST'&&(a=match(/^\/api\/conversations\/(\d+)\/read$/))){
    const n=id(a[1]);thread(n,u);const b=await read(),last=id(b.last_id);run(db,'UPDATE messages SET read_at='+DATE+' WHERE conversation_id=? AND id<=? AND sender_id<>? AND read_at IS NULL',n,last,u.id);return reply({ok:true});
   }
   if(m==='POST'&&p==='/api/reports'){
    requireUser(u);rate('report:'+u.id,8,3600000);const b=await read(),n=b.item_id?id(b.item_id):null;if(n)findItem(n);
    const key=run(db,'INSERT INTO reports(user_id,item_id,subject,body) VALUES(?,?,?,?)',u.id,n,str(b.subject,'الموضوع',2,120),str(b.body,'التفاصيل',3,2000));return reply({id:Number(key.lastInsertRowid)},201);
   }
   if(p.startsWith('/api/admin/')){
    requireAdmin(u);
    if(m==='GET'&&p==='/api/admin/stats'){
     return reply({users:get(db,'SELECT COUNT(*) n FROM users').n,items:get(db,"SELECT COUNT(*) n FROM items WHERE status='active'").n,messages:get(db,'SELECT COUNT(*) n FROM messages').n,reports:get(db,"SELECT COUNT(*) n FROM reports WHERE status='new'").n});
    }
    if(m==='GET'&&p==='/api/admin/users')return reply(all(db,`SELECT u.id,u.name,u.phone,u.email,u.location,u.role,u.status,u.created_at,u.password_hash IS NULL needs_reset,
     (SELECT COUNT(*) FROM items WHERE user_id=u.id AND status<>'deleted') items_count FROM users u ORDER BY id DESC`));
    if(m==='GET'&&p==='/api/admin/items')return reply(parse(all(db,LIST+' ORDER BY i.id DESC')));
    if(m==='GET'&&p==='/api/admin/reports')return reply(all(db,'SELECT r.*,u.name user_name,u.phone user_phone,i.title item_title FROM reports r JOIN users u ON u.id=r.user_id LEFT JOIN items i ON i.id=r.item_id ORDER BY r.id DESC'));
    if(m==='GET'&&p==='/api/admin/audit')return reply(all(db,'SELECT a.*,u.name actor_name FROM audit a JOIN users u ON u.id=a.actor_id ORDER BY a.id DESC LIMIT 200'));
    if(m==='PATCH'&&(a=match(/^\/api\/admin\/users\/(\d+)$/))){
     const n=id(a[1]),b=await read(),target=get(db,'SELECT * FROM users WHERE id=?',n);
     if(!target)fail(404,'الحساب غير موجود');if(target.role==='admin')fail(403,'حساب الإدارة محمي');
     if(!['active','suspended'].includes(b.status))fail(400,'حالة غير صالحة');
     tx(db,()=>{run(db,'UPDATE users SET status=? WHERE id=?',b.status,n);if(b.status==='suspended')run(db,'DELETE FROM sessions WHERE user_id=?',n);audit(u,'user_'+b.status,n)});return reply({ok:true});
    }
    if(m==='PATCH'&&(a=match(/^\/api\/admin\/items\/(\d+)$/))){
     const n=id(a[1]),b=await read(),target=findItem(n);if(!['active','hidden','deleted'].includes(b.status)||target.status==='deleted'||(b.status==='active'&&target.status!=='hidden')||(b.status==='hidden'&&target.status!=='active'))fail(400,'حالة غير صالحة');
     tx(db,()=>{run(db,'UPDATE items SET status=? WHERE id=?',b.status,n);audit(u,'item_'+b.status,n)});return reply({ok:true});
    }
    if(m==='PATCH'&&(a=match(/^\/api\/admin\/reports\/(\d+)$/))){
     const n=id(a[1]);if(!get(db,'SELECT id FROM reports WHERE id=?',n))fail(404,'البلاغ غير موجود');
     tx(db,()=>{run(db,"UPDATE reports SET status='closed' WHERE id=?",n);audit(u,'report_closed',n)});return reply({ok:true});
    }
   }
   fail(404,'المسار غير موجود');
  }catch(e){if(!e.status)console.error('Request failed:',e.message);if(!res.headersSent)send(res,e.status||500,{error:e.status?e.message:'حدث خطأ في الخادم، حاول مجدداً'});else res.end()}
 });
 server.requestTimeout=30000;server.headersTimeout=10000;
 server.on('close',()=>clearInterval(timer));
 return server;
}
if(require.main===module){
 const port=Number(process.env.PORT||3000),host=process.env.HOST||'127.0.0.1';
 const server=createServer();
 server.on('error',e=>{console.error(e.code==='EADDRINUSE'?'المنفذ مستخدم. أغلق النسخة السابقة أو غيّر PORT.':e.message);process.exitCode=1});
 server.listen(port,host,()=>console.log('خزنة بنات الأردن: http://'+host+':'+port));
}
module.exports={createServer};
