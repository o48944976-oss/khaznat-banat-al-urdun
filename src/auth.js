const {randomBytes,scrypt,timingSafeEqual,createHash}=require('node:crypto');
const {promisify}=require('node:util');
const {get,run}=require('./db');
const derive=promisify(scrypt);
const LIFE=7*24*60*60*1000;
const hash=x=>createHash('sha256').update(x).digest('hex');
async function hashPassword(password){
 const salt=randomBytes(16).toString('hex');
 const key=await derive(password,salt,64,{N:32768,r:8,p:1,maxmem:64*1024*1024});
 return 'scrypt$'+salt+'$'+key.toString('hex');
}
async function verifyPassword(password,encoded){
 if(typeof password!=='string'||password.length>128)return false;
 const [kind,salt,key]=String(encoded||'').split('$');
 const valid=kind==='scrypt'&&/^[a-f0-9]{32}$/.test(salt||'')&&/^[a-f0-9]{128}$/.test(key||'');
 const test=await derive(password,valid?salt:'00000000000000000000000000000000',64,{N:32768,r:8,p:1,maxmem:64*1024*1024});
 return valid&&timingSafeEqual(test,Buffer.from(key,'hex'));
}
function cookie(token='',secure=false,maxAge=0){return 'khazna_session='+token+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+maxAge+(secure?'; Secure':'')}
function tokenFrom(req){return /(?:^|;\s*)khazna_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie||'')?.[1]}
function session(db,res,userId,secure){
 const token=randomBytes(32).toString('hex');
 run(db,'DELETE FROM sessions WHERE expires < ?',Date.now());
 run(db,'INSERT INTO sessions VALUES (?,?,?)',hash(token),userId,Date.now()+LIFE);
 res.setHeader('Set-Cookie',cookie(token,secure,LIFE/1000));
}
function identify(db,req){const t=tokenFrom(req);if(!t)return null;return get(db,`SELECT u.id,u.phone,u.email,u.name,u.location,u.role,u.status,u.password_hash FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.hash=? AND s.expires>? AND u.status='active' AND u.password_hash IS NOT NULL`,hash(t),Date.now())||null}
function logout(db,req,res,secure){const t=tokenFrom(req);if(t)run(db,'DELETE FROM sessions WHERE hash=?',hash(t));res.setHeader('Set-Cookie',cookie('',secure))}
function publicUser(u){return {id:u.id,name:u.name,phone:u.phone,email:u.email,location:u.location,role:u.role}}
module.exports={hashPassword,verifyPassword,session,identify,logout,publicUser};
