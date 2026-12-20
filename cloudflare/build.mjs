import {readFileSync,writeFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
const files={'/index.html':['index.html','text/html; charset=utf-8'],'/styles.css':['styles.css','text/css; charset=utf-8'],'/app.js':['app.js','text/javascript; charset=utf-8'],'/fashion-banner.webp':['fashion-banner.webp','image/webp',true],'/icon.png':['icon.png','image/png',true],'/manifest.webmanifest':['manifest.webmanifest','application/manifest+json; charset=utf-8'],'/sw.js':['sw.js','text/javascript; charset=utf-8']};
const assets={};
for(const [route,[name,type,base64]] of Object.entries(files)){
 const raw=readFileSync(new URL('./web/'+name,import.meta.url));
 const body=(base64?raw:gzipSync(raw)).toString('base64');
 assets[route]={body,type,base64:true,...(!base64?{gzip:true}:{})};
}
assets['/']=assets['/index.html'];
writeFileSync(new URL('./assets.mjs',import.meta.url),'export const ASSETS='+JSON.stringify(assets)+';\n');
