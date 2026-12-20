'use strict';
const {randomBytes}=require('node:crypto');
const {openDb,get,run,tx}=require('../src/db');
const {hashPassword}=require('../src/auth');
const V=require('../src/validation');
(async()=>{
 const db=openDb();
 const args=process.argv.slice(2),reset=args[0]==='reset';
 let phoneArg=reset?args[1]:args[0];
 const existing=get(db,"SELECT id,phone FROM users WHERE role='admin' ORDER BY id LIMIT 1");
 if(!phoneArg&&!reset&&existing)phoneArg=existing.phone;
 if(!phoneArg){console.log('لإنشاء المالك: npm run admin -- 07XXXXXXXX\nلإعادة كلمة مرور مستخدم بعد التحقق من هويته: npm run admin -- reset 07XXXXXXXX');db.close();return}
 const ph=V.phone(phoneArg);
 const user=get(db,'SELECT id,role,status FROM users WHERE phone=?',ph);
 if(reset&&!user)throw new Error('الحساب غير موجود');
 if(!reset&&existing&&existing.phone!==ph)throw new Error('حساب المالك موجود. استخدم رقمه لإعادة تعيينه. لا يمكن ترقية حساب ثانٍ بهذا الأمر.');
 if(!reset&&user&&user.role!=='admin'&&!existing)throw new Error('الرقم مسجل لمستخدم عادي. أنشئ حساب المالك برقم خاص قبل فتح التسجيل.');
 const pw=randomBytes(18).toString('base64url'),hashed=await hashPassword(pw);
 tx(db,()=>{
  if(user){run(db,'UPDATE users SET password_hash=? WHERE id=?',hashed,user.id);run(db,'DELETE FROM sessions WHERE user_id=?',user.id);run(db,'DELETE FROM recovery_codes WHERE user_id=?',user.id)}
  else run(db,"INSERT INTO users(phone,name,password_hash,role) VALUES(?,'إدارة الخزنة',?,'admin')",ph,hashed);
 });
 db.close();
 console.log('تم تعيين كلمة مرور قوية جديدة. سلّمها لصاحب الحساب فقط، وغيّرها من صفحة الحساب بعد الدخول.');
 console.log('رقم الدخول: '+ph+'\nكلمة المرور: '+pw);
 if(user?.status==='suspended')console.log('تنبيه: الحساب موقوف ويحتاج إعادة تفعيل من الإدارة.');
})().catch(e=>{console.error(e.message);process.exitCode=1});
