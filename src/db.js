const {DatabaseSync}=require('node:sqlite');
const fs=require('node:fs');
const path=require('node:path');
const ROOT=path.resolve(__dirname,'..');
function openDb(filename=process.env.DB_PATH||path.join(ROOT,'data','market.sqlite')){
 if(filename!==':memory:') fs.mkdirSync(path.dirname(path.resolve(filename)),{recursive:true,mode:0o700});
 const db=new DatabaseSync(filename);
 db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;');
 db.exec(fs.readFileSync(path.join(__dirname,'schema.sql'),'utf8'));
 return db;
}
const get=(d,s,...a)=>d.prepare(s).get(...a);
const all=(d,s,...a)=>d.prepare(s).all(...a);
const run=(d,s,...a)=>d.prepare(s).run(...a);
function tx(db,fn){db.exec('BEGIN IMMEDIATE');try{const x=fn();db.exec('COMMIT');return x}catch(e){db.exec('ROLLBACK');throw e}}
module.exports={openDb,get,all,run,tx,ROOT};
