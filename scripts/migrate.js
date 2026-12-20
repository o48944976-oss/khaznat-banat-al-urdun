'use strict';
const fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {openDb,get,all,run,tx,ROOT}=require('../src/db');
const {imageMime,phone}=require('../src/validation');
const source=path.resolve(process.argv[2]||path.join(ROOT,'legacy','khaznat.db'));
const db=openDb();
const version='legacy-sqlite-v1';
if(get(db,'SELECT name FROM migrations WHERE name=?',version)){console.log('تم نقل البيانات سابقاً — لا حاجة لإعادة العملية.');db.close();process.exit(0)}
if(!fs.existsSync(source))throw new Error('لم يتم العثور على قاعدة البيانات القديمة: '+source);
if(get(db,'SELECT COUNT(*) n FROM users').n)throw new Error('الترحيل مخصص لقاعدة بيانات جديدة فارغة؛ لم يتم تعديل البيانات.');
const old=new DatabaseSync(source,{readOnly:true});
const date=d=>{const x=new Date(String(d||'').replace(' ','T')+(String(d||'').endsWith('Z')?'':'Z'));return Number.isNaN(+x)?new Date().toISOString():x.toISOString()};
const ownerArg=process.argv[3]||process.env.LEGACY_ADMIN_PHONE;
if(!ownerArg){db.close();old.close();throw new Error('حدد رقم المالك: npm run migrate -- <legacy-db-path> <owner-phone>');}
const legacyAdmin=phone(ownerArg);
if(!get(old,'SELECT id FROM users WHERE phone=?',legacyAdmin)){db.close();old.close();throw new Error('رقم المالك غير موجود في قاعدة البيانات القديمة.');}
const report={users:0,items:0,images:0,messages:0,favorites:0,bag:0,reports:0,archivedThreads:0,skipped:[]};
tx(db,()=>{
 for(const u of all(old,'SELECT * FROM users ORDER BY id')){
  const em=u.email?.trim().toLowerCase()||null;
  run(db,'INSERT INTO users(id,phone,email,name,location,role,created_at) VALUES(?,?,?,?,?,?,?)',u.id,u.phone,em,u.phone===legacyAdmin?'إدارة الخزنة':'عضوة '+u.id,u.location||'',u.phone===legacyAdmin?'admin':'user',date(u.created_at));report.users++;
 }
 for(const i of all(old,'SELECT * FROM items ORDER BY id')){
  if(!get(db,'SELECT id FROM users WHERE id=?',i.user_id)){report.skipped.push('إعلان بلا مستخدم: '+i.id);continue}
  const price=Math.round(Number(i.price)*1000);
  run(db,'INSERT INTO items(id,user_id,title,description,price_fils,location,created_at) VALUES(?,?,?,?,?,?,?)',i.id,i.user_id,i.title,i.description||'',Math.min(100000000,Math.max(0,price||0)),i.location||'',date(i.created_at));report.items++;
  const basename=path.basename(i.image_path||'');
  const img=path.join(path.dirname(source),'uploads','items',basename);
  if(basename&&fs.existsSync(img)&&fs.statSync(img).isFile()){
   const content=fs.readFileSync(img),mime=imageMime(content);
   if(mime&&content.length<=4*1024*1024){run(db,'INSERT INTO item_images(item_id,mime,content,position) VALUES(?,?,?,0)',i.id,mime,content);report.images++;continue}
  }
  report.skipped.push('صورة غير متاحة للإعلان '+i.id);
 }
 for(const table of ['favorites','bag'])for(const row of all(old,'SELECT * FROM '+table)){
  if(get(db,'SELECT id FROM items WHERE id=?',row.item_id)&&get(db,'SELECT id FROM users WHERE id=?',row.user_id)){run(db,'INSERT OR IGNORE INTO '+table+' VALUES(?,?)',row.user_id,row.item_id);report[table]++}
  else report.skipped.push(table+' سجل يتيم #'+row.id);
 }
 for(const row of all(old,'SELECT * FROM messages ORDER BY id')){
  if(row.sender_id===row.receiver_id||!get(db,'SELECT id FROM users WHERE id=?',row.sender_id)||!get(db,'SELECT id FROM users WHERE id=?',row.receiver_id)||!row.item_id){report.skipped.push('رسالة لم تنقل #'+row.id);continue}
  let i=get(db,'SELECT * FROM items WHERE id=?',row.item_id);
  if(!i){run(db,"INSERT INTO items(id,user_id,title,price_fils,status) VALUES(?,?,?,0,'deleted')",row.item_id,row.receiver_id,'إعلان محذوف (أرشيف)');i=get(db,'SELECT * FROM items WHERE id=?',row.item_id);report.archivedThreads++}
  if(![row.sender_id,row.receiver_id].includes(i.user_id)){report.skipped.push('رسالة غير مرتبطة ببائع الإعلان #'+row.id);continue}
  const buyer=row.sender_id===i.user_id?row.receiver_id:row.sender_id;
  run(db,'INSERT OR IGNORE INTO conversations(item_id,buyer_id,seller_id,created_at) VALUES(?,?,?,?)',i.id,buyer,i.user_id,date(row.created_at));
  const c=get(db,'SELECT id FROM conversations WHERE item_id=? AND buyer_id=? AND seller_id=?',i.id,buyer,i.user_id);
  const text=String(row.message||'').trim();
  if(!text){report.skipped.push('رسالة فارغة #'+row.id);continue}
  run(db,'INSERT INTO messages(id,conversation_id,sender_id,body,created_at) VALUES(?,?,?,?,?)',row.id,c.id,row.sender_id,text.slice(0,2000),date(row.created_at));report.messages++;
 }
 for(const r of all(old,'SELECT * FROM contact_messages')){
  if(r.user_id&&get(db,'SELECT id FROM users WHERE id=?',r.user_id)){run(db,'INSERT INTO reports(user_id,subject,body,status,created_at) VALUES(?,?,?,?,?)',r.user_id,r.subject,r.message,r.status==='new'?'new':'closed',date(r.created_at));report.reports++}
  else report.skipped.push('رسالة دعم تحتاج مراجعة #'+r.id)
 }
 run(db,'INSERT INTO migrations(name) VALUES(?)',version);
});
db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
const fk=all(db,'PRAGMA foreign_key_check');
db.close();old.close();
console.log(JSON.stringify({report,foreignKeyIssues:fk.length},null,2));
console.log('لأسباب أمنية كل الحسابات القديمة تحتاج تعيين كلمة مرور جديدة يدوياً. النسخة الأصلية محفوظة داخل legacy.');
