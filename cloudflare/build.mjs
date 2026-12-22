import {readFileSync,writeFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
const files={'/index.html':['index.html','text/html; charset=utf-8'],'/policies.html':['policies.html','text/html; charset=utf-8'],'/styles.css':['styles.css','text/css; charset=utf-8'],'/app.js':['app.js','text/javascript; charset=utf-8'],'/fashion-banner.webp':['fashion-banner.webp','image/webp',true],'/icon.png':['icon.png','image/png',true],'/manifest.webmanifest':['manifest.webmanifest','application/manifest+json; charset=utf-8'],'/sw.js':['sw.js','text/javascript; charset=utf-8']};
files['/.well-known/assetlinks.json']=['.well-known/assetlinks.json','application/json; charset=utf-8'];
files['/Jordan-Closet.apk']=['downloads/Jordan-Closet.apk','application/vnd.android.package-archive',true,'attachment; filename="Jordan-Closet.apk"'];
files['/android']=['android.html','text/html; charset=utf-8'];
files['/iphone']=['iphone.html','text/html; charset=utf-8'];
files['/apple-touch-icon.png']=['apple-touch-icon.png','image/png',true];
const assets={};
for(const [route,[name,type,base64,disposition]] of Object.entries(files)){
 const raw=readFileSync(new URL('./web/'+name,import.meta.url));
 const body=(base64?raw:gzipSync(raw)).toString('base64');
 const etag='"'+createHash('sha256').update(raw).digest('hex')+'"';
 assets[route]={body,type,etag,base64:true,...(!base64?{gzip:true}:{}),...(disposition?{disposition}:{})};
}
assets['/']=assets['/index.html'];
writeFileSync(new URL('./assets.mjs',import.meta.url),'export const ASSETS='+JSON.stringify(assets)+';\n');
