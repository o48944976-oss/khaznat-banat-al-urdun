'use strict';
const fs=require('node:fs'),path=require('node:path'),{openDb,ROOT}=require('../src/db');
const folder=path.resolve(process.argv[2]||path.join(ROOT,'backups'));
fs.mkdirSync(folder,{recursive:true,mode:0o700});
const target=path.join(folder,'market-'+new Date().toISOString().replace(/[:.]/g,'-')+'.sqlite');
const db=openDb();
try{db.prepare('VACUUM INTO ?').run(target);console.log('تم حفظ نسخة احتياطية متسقة: '+target)}finally{db.close()}
