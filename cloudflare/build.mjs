import {readFileSync,writeFileSync} from 'node:fs';
const files={'/index.html':['index.html','text/html; charset=utf-8'],'/styles.css':['styles.css','text/css; charset=utf-8'],'/app.js':['app.js','text/javascript; charset=utf-8']};
const assets={};
for(const [route,[name,type]] of Object.entries(files)){
 let body=readFileSync(new URL('../public/'+name,import.meta.url),'utf8');
 if(name==='app.js'){
  body=body.replace('حتى 4 ميغابايت لكل صورة','حتى 1 ميغابايت لكل صورة').replace('4*1024*1024','1024*1024').replace('أقل من 4MB','أقل من 1MB');
 }
 assets[route]={body,type};
}
assets['/']=assets['/index.html'];
writeFileSync(new URL('./assets.mjs',import.meta.url),'export const ASSETS='+JSON.stringify(assets)+';\n');
