import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import worker from './worker.mjs';
const sqlite=new DatabaseSync(':memory:');sqlite.exec('PRAGMA foreign_keys=ON;'+readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
const DB={
 prepare(sql){let params=[];return{bind(...p){params=p;return this},async first(){return sqlite.prepare(sql).get(...params)||null},async all(){return {results:sqlite.prepare(sql).all(...params)}},async run(){const r=sqlite.prepare(sql).run(...params);return{meta:{changes:r.changes,last_row_id:r.lastInsertRowid}}}}},
 async batch(statements){sqlite.exec('BEGIN');try{const results=[];for(const s of statements)results.push(await s.run());sqlite.exec('COMMIT');return results}catch(e){sqlite.exec('ROLLBACK');throw e}}
};
const env={DB};
async function req(path,method='GET',body,cookie,status=200){
 const headers={'CF-Connecting-IP':'127.0.0.1'};if(cookie)headers.cookie=cookie;if(body!==undefined)headers['Content-Type']='application/json';
 const r=await worker.fetch(new Request('https://example.test'+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)}),env);
 const result=r.headers.get('Content-Type')?.includes('json')?await r.json():await r.arrayBuffer();assert.equal(r.status,status,JSON.stringify(result));return {r,result,cookie:r.headers.get('Set-Cookie')?.split(';')[0]};
}
await req('/api/health');await req('/');await req('/api/items');
let seller=await req('/api/register','POST',{phone:'0770000001',name:'Seller',password:'test-password-one'},null,201);
let buyer=await req('/api/register','POST',{phone:'0770000002',name:'Buyer',password:'test-password-two'},null,201);
let login=await req('/api/login','POST',{identifier:'0770000002',password:'test-password-two'});assert.equal(login.result.user.id,buyer.result.user.id);
await req('/api/login','POST',{identifier:'0770000002',password:'incorrect'},null,401);
const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jA2sAAAAASUVORK5CYII=';
const item={title:'فستان',description:'test',price:'10',category:'فساتين',condition:'جديدة',location:'عمّان',size:'M',images:[png]};
const posted=await req('/api/items','POST',item,seller.cookie,201),n=posted.result.id;
let market=(await req('/api/items')).result;assert.equal(market.total,1);assert.equal(market.items[0].image_ids.length,1);
await req('/api/images/'+market.items[0].image_ids[0]);
await req('/api/items/'+n,'PUT',item,seller.cookie);await req('/api/items/'+n,'PUT',item,buyer.cookie,403);
let chat=(await req('/api/conversations','POST',{item_id:n},buyer.cookie,201)).result.id;
await req('/api/conversations/'+chat+'/messages','POST',{body:'hello'},buyer.cookie,201);
assert.equal((await req('/api/conversations/'+chat+'/messages','GET',undefined,seller.cookie)).result.messages[0].body,'hello');
await req('/api/conversations/'+chat+'/read','POST',{last_id:1},seller.cookie);
assert.equal((await req('/api/conversations','GET',undefined,seller.cookie)).result[0].unread,0);
await req('/api/admin/stats','GET',undefined,buyer.cookie,403);
sqlite.prepare("UPDATE users SET role='admin' WHERE id=?").run(seller.result.user.id);
await req('/api/admin/stats','GET',undefined,seller.cookie);
await req('/api/admin/items/'+n,'PATCH',{status:'hidden'},seller.cookie);
assert.equal((await req('/api/items')).result.total,0);
await req('/api/admin/users/'+buyer.result.user.id,'PATCH',{status:'suspended'},seller.cookie);
assert.equal((await req('/api/me','GET',undefined,buyer.cookie)).result.user,null);
await req('/api/me/password','PUT',{currentPassword:'test-password-one',newPassword:'new-password-one'},seller.cookie);
await req('/api/login','POST',{identifier:'0770000001',password:'new-password-one'});
console.log('PASS: health, assets, registration, login, listing/photo, shared market, authorization, chats/read receipts, admin, suspension, password change.');
