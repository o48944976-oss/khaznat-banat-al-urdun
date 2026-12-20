// Local-only Worker-compatible development server; does not contact the production D1 database.
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,mkdirSync,readdirSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {createServer} from 'node:http';
import {Readable} from 'node:stream';
import './build.mjs';
const {default:worker}=await import('./worker.mjs');
const dbPath=process.env.WESAM_DEV_DB||resolve('data/wesam-dev.sqlite');
mkdirSync(dirname(dbPath),{recursive:true});
const sqlite=new DatabaseSync(dbPath);
sqlite.exec('PRAGMA foreign_keys=ON;'+readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
const migrations=new URL('./migrations/',import.meta.url);
for(const file of readdirSync(migrations).filter(name=>name.endsWith('.sql')).sort()){
 sqlite.exec(readFileSync(new URL(file,migrations),'utf8'));
}
const DB={
 prepare(sql){let params=[];return{bind(...p){params=p;return this},async first(){return sqlite.prepare(sql).get(...params)||null},async all(){return{results:sqlite.prepare(sql).all(...params)}},syncRun(){const r=sqlite.prepare(sql).run(...params);return{meta:{changes:r.changes,last_row_id:r.lastInsertRowid}}},async run(){return this.syncRun()}}},
 async batch(statements){sqlite.exec('BEGIN');try{const results=statements.map(s=>s.syncRun());sqlite.exec('COMMIT');return results}catch(e){sqlite.exec('ROLLBACK');throw e}}
};
const port=Number(process.env.PORT||3004),env={DB,PUBLIC_ORIGIN:'http://localhost:'+port};
createServer(async(req,res)=>{try{
 const url='http://'+req.headers.host+req.url,init={method:req.method,headers:req.headers};
 if(!['GET','HEAD'].includes(req.method)){init.body=Readable.toWeb(req);init.duplex='half'}
 const pending=[],r=await worker.fetch(new Request(url,init),env,{waitUntil:p=>pending.push(p)});
 res.statusCode=r.status;for(const [name,value] of r.headers)if(name!=='set-cookie')res.setHeader(name,value);
 const cookies=r.headers.getSetCookie();if(cookies.length)res.setHeader('Set-Cookie',cookies.map(c=>c.replace(/; Secure/g,'')));
 if(r.body)Readable.fromWeb(r.body).pipe(res);else res.end();
 Promise.allSettled(pending).catch(()=>{});
 }catch(e){res.statusCode=500;res.end('Development server error');console.error(e.message)}}).listen(port,'127.0.0.1',()=>console.log('WESAM FASHION local development: http://localhost:'+port));
