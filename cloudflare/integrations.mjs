import {Buffer} from 'node:buffer';
const enc=new TextEncoder(),b64=b=>Buffer.from(b).toString('base64url'),decode=s=>Buffer.from(s,'base64url');
export const random=()=>b64(crypto.getRandomValues(new Uint8Array(32)));
export const sha=async value=>b64(await crypto.subtle.digest('SHA-256',enc.encode(value)));
const providers={
 google:{authorize:'https://accounts.google.com/o/oauth2/v2/auth',token:'https://oauth2.googleapis.com/token',keys:'https://www.googleapis.com/oauth2/v3/certs',issuer:['https://accounts.google.com','accounts.google.com'],scope:'openid email profile'},
 apple:{authorize:'https://appleid.apple.com/auth/authorize',token:'https://appleid.apple.com/auth/token',keys:'https://appleid.apple.com/auth/keys',issuer:['https://appleid.apple.com'],scope:'name email'},
 facebook:{authorize:'https://www.facebook.com/v27.0/dialog/oauth',token:'https://graph.facebook.com/v27.0/oauth/access_token',scope:'public_profile'}
};
export function configured(env,p){return Boolean(providers[p]&&env[p.toUpperCase()+'_CLIENT_ID']&&env[p.toUpperCase()+'_CLIENT_SECRET']&&env.PUBLIC_ORIGIN)}
export function capabilities(env){return {oauth:Object.fromEntries(Object.keys(providers).map(p=>[p,configured(env,p)])),otp:false,push:env.VAPID_PUBLIC_KEY&&env.VAPID_PRIVATE_JWK?env.VAPID_PUBLIC_KEY:null,live:!!env.LIVE}}
export async function oauthURL(env,p,state,verifier,nonce){
 const conf=providers[p],redirect_uri=env.PUBLIC_ORIGIN+'/api/oauth/'+p+'/callback',q=new URLSearchParams({client_id:env[p.toUpperCase()+'_CLIENT_ID'],redirect_uri,response_type:'code',scope:conf.scope,state});
 if(p!=='facebook')q.set('nonce',nonce);
 if(p==='google'){q.set('code_challenge',await sha(verifier));q.set('code_challenge_method','S256');q.set('prompt','select_account')}
 if(p==='apple')q.set('response_mode','form_post');
 return conf.authorize+'?'+q;
}
async function jsonFetch(url,options={}){const r=await fetch(url,{...options,redirect:'error',signal:AbortSignal.timeout(10000)});if(!r.ok)throw new Error('Provider request failed');return r.json()}
const SAFE_OAUTH_CODES=new Set(['invalid_client','invalid_grant','invalid_request','unauthorized_client','redirect_uri_mismatch','access_denied','temporarily_unavailable']);
class OAuthExchangeError extends Error{
 constructor(reference){super('OAuth verification failed');this.reference=reference}
}
export function oauthFailureReference(error){
 return error instanceof OAuthExchangeError && /^[A-Z0-9_-]{3,48}$/.test(error.reference)?error.reference:'OAUTH-UNEXPECTED';
}
function networkCategory(error){
 const name=String(error?.name||''),message=String(error?.message||'').toLowerCase();
 if(name==='AbortError'||name==='TimeoutError'||/timeout|timed out|aborted/.test(message))return 'TIMEOUT';
 if(/blocked|not allowed|not permitted|denied|allowlist|egress|network policy|forbidden/.test(message))return 'BLOCKED';
 if(/enotfound|eai_again|dns|name resolution/.test(message))return 'DNS';
 if(/certificate|tls|ssl/.test(message))return 'TLS';
 if(/not a function|is not defined|not supported|unsupported|not implemented/.test(message))return 'RUNTIME';
 if(/connection reset|econnreset|econnrefused|connection refused/.test(message))return 'CONNECTION';
 return 'NETWORK';
}
async function oauthFetch(url,options,stage){
 let response,controller,timer;
 try{
  controller=new AbortController();
  timer=setTimeout(()=>controller.abort(),15000);
  response=await fetch(url,{...options,redirect:'manual',signal:controller.signal});
 }catch(error){throw new OAuthExchangeError(stage+'-'+networkCategory(error))}
 finally{if(timer!==undefined)clearTimeout(timer)}
 // Never forward client credentials to a redirect target.
 if(response.status>=300&&response.status<400)throw new OAuthExchangeError(stage+'-REDIRECT');
 let body;
 try{body=await response.json()}catch{throw new OAuthExchangeError(stage+'-HTTP_'+response.status)}
 if(!response.ok){
  const reported=typeof body?.error==='string'&&SAFE_OAUTH_CODES.has(body.error)?body.error.toUpperCase():'HTTP_'+response.status;
  throw new OAuthExchangeError(stage+'-'+reported);
 }
 return body;
}
// Admin-only connectivity check: no real auth code, account or token is used.
// Keep all provider error messages and credentials out of the returned result.
export async function googleConnectivity(env){
 if(!configured(env,'google'))return {configured:false};
 async function probe(fn){try{await fn();return 'REACHED'}catch(e){return oauthFailureReference(e)}}
 const conf=providers.google;
 const params=new URLSearchParams({client_id:env.GOOGLE_CLIENT_ID,client_secret:env.GOOGLE_CLIENT_SECRET,code:'invalid-connectivity-test-code',redirect_uri:env.PUBLIC_ORIGIN+'/api/oauth/google/callback',grant_type:'authorization_code',code_verifier:random()});
 const [token,keys]=await Promise.all([
  probe(()=>oauthFetch(conf.token,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded','Accept':'application/json'},body:params.toString()},'OAUTH-TOKEN')),
  probe(()=>oauthFetch(conf.keys,{},'OAUTH-KEYS'))
 ]);
 return {configured:true,token,keys};
}

async function validateJWT(token,conf,client,nonce){
 if(typeof token!=='string'||token.length>16000)throw new Error('Invalid identity token');
 const [a,b,c,...rest]=token.split('.');if(!a||!b||!c||rest.length)throw new Error('Invalid identity token');
 const h=JSON.parse(decode(a)),p=JSON.parse(decode(b));if(h.alg!=='RS256'||typeof h.kid!=='string')throw new Error('Invalid token header');
 const keys=await oauthFetch(conf.keys,{},'OAUTH-KEYS'),jwk=Array.isArray(keys?.keys)&&keys.keys.find(k=>k.kid===h.kid&&k.kty==='RSA');if(!jwk)throw new OAuthExchangeError('OAUTH-KEYS-UNKNOWN');
 const key=await crypto.subtle.importKey('jwk',jwk,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
 const now=Math.floor(Date.now()/1000);
 if(!await crypto.subtle.verify('RSASSA-PKCS1-v1_5',key,decode(c),enc.encode(a+'.'+b))||!conf.issuer.includes(p.iss)||p.aud!==client||!Number.isFinite(p.exp)||p.exp<=now||!Number.isFinite(p.iat)||p.iat>now+120||p.nonce!==nonce||typeof p.sub!=='string'||!p.sub||p.sub.length>255)throw new Error('Identity validation failed');
 return p;
}
export async function exchangeOAuth(env,p,code,verifier,nonce,appleUser){
 const conf=providers[p],client=env[p.toUpperCase()+'_CLIENT_ID'],secret=env[p.toUpperCase()+'_CLIENT_SECRET'];
 const params=new URLSearchParams({client_id:client,client_secret:secret,code,redirect_uri:env.PUBLIC_ORIGIN+'/api/oauth/'+p+'/callback',grant_type:'authorization_code'});
 if(p==='google')params.set('code_verifier',verifier);
 const token=p==='facebook'?await jsonFetch(conf.token+'?'+params):await oauthFetch(conf.token,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded','Accept':'application/json'},body:params.toString()},'OAUTH-TOKEN');
 if(p==='facebook'){
  const verified=await jsonFetch('https://graph.facebook.com/v27.0/debug_token?'+new URLSearchParams({input_token:token.access_token,access_token:client+'|'+secret}));
  if(!verified.data?.is_valid||String(verified.data.app_id)!==client||!verified.data.user_id)throw new Error('Invalid Facebook token');
  const me=await jsonFetch('https://graph.facebook.com/v27.0/me?fields=id,name',{headers:{Authorization:'Bearer '+token.access_token}});
  if(String(me.id)!==String(verified.data.user_id))throw new Error('Facebook subject mismatch');
  return {subject:String(me.id),name:me.name||'عضوة جديدة',email:null};
 }
 let claims;try{claims=await validateJWT(token?.id_token,conf,client,nonce)}catch(error){if(error instanceof OAuthExchangeError)throw error;throw new OAuthExchangeError('OAUTH-IDENTITY')}
 let name=claims.name;
 if(p==='apple'&&appleUser){try{const v=JSON.parse(appleUser);name=[v.name?.firstName,v.name?.lastName].filter(Boolean).join(' ')}catch{}}
 return {subject:claims.sub,name:name||'عضوة جديدة',email:claims.email_verified===true||claims.email_verified==='true'?claims.email:null};
}
// Live socket signals contain no personal data or message bodies; the Worker rechecks access on data requests.
export class LiveInbox{
 constructor(state){this.state=state}
 async fetch(req){
  if(req.headers.get('Upgrade')==='websocket'){
   const pair=new WebSocketPair(),[client,server]=Object.values(pair);this.state.acceptWebSocket(server);
   return new Response(null,{status:101,webSocket:client});
  }
  if(req.method==='POST'){
   for(const ws of this.state.getWebSockets())try{ws.send('refresh')}catch{}
   return new Response('ok');
  }
  return new Response('Not found',{status:404});
 }
 webSocketMessage(ws,message){if(message==='ping')ws.send('pong')}
 webSocketClose(ws,code,reason){try{ws.close(code,reason)}catch{}}
 webSocketError(ws){try{ws.close(1011,'Connection error')}catch{}}
}
export async function signal(env,userIds){
 if(!env.LIVE)return;
 await Promise.all([...new Set(userIds)].map(async n=>{try{await env.LIVE.get(env.LIVE.idFromName(String(n))).fetch('https://inbox.internal/refresh',{method:'POST'})}catch{}}))
}
export function validPushEndpoint(endpoint){
 try{const u=new URL(endpoint),h=u.hostname;return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com'].includes(h)&&endpoint.length<2048}catch{return false}
}
const concat=(...parts)=>Buffer.concat(parts.map(x=>Buffer.from(x)));
async function hkdf(secret,salt,info,length){
 const key=await crypto.subtle.importKey('raw',secret,'HKDF',false,['deriveBits']);
 return Buffer.from(await crypto.subtle.deriveBits({name:'HKDF',hash:'SHA-256',salt,info},key,length*8))
}
async function vapid(env,endpoint){
 const jwk=JSON.parse(env.VAPID_PRIVATE_JWK),key=await crypto.subtle.importKey('jwk',jwk,{name:'ECDSA',namedCurve:'P-256'},false,['sign']);
 const head=b64(enc.encode(JSON.stringify({typ:'JWT',alg:'ES256'}))),payload=b64(enc.encode(JSON.stringify({aud:new URL(endpoint).origin,exp:Math.floor(Date.now()/1000)+3600,sub:env.VAPID_SUBJECT||env.PUBLIC_ORIGIN})));
 const sig=b64(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key,enc.encode(head+'.'+payload)));
 return 'vapid t='+head+'.'+payload+'.'+sig+', k='+env.VAPID_PUBLIC_KEY;
}
export async function sendPush(env,record,notification){
 if(!capabilities(env).push||!validPushEndpoint(record.endpoint))return 0;
 const client=decode(record.p256dh),auth=decode(record.auth);if(client.length!==65||auth.length!==16)return 410;
 const kp=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']),pub=Buffer.from(await crypto.subtle.exportKey('raw',kp.publicKey)),peer=await crypto.subtle.importKey('raw',client,{name:'ECDH',namedCurve:'P-256'},false,[]),shared=await crypto.subtle.deriveBits({name:'ECDH',public:peer},kp.privateKey,256);
 const ikm=await hkdf(shared,auth,concat(enc.encode('WebPush: info\0'),client,pub),32);
 const salt=crypto.getRandomValues(new Uint8Array(16)),cek=await hkdf(ikm,salt,enc.encode('Content-Encoding: aes128gcm\0'),16),nonce=await hkdf(ikm,salt,enc.encode('Content-Encoding: nonce\0'),12);
 const key=await crypto.subtle.importKey('raw',cek,'AES-GCM',false,['encrypt']),plain=concat(enc.encode(JSON.stringify(notification)),Uint8Array.of(2)),cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv:nonce},key,plain);
 const header=Buffer.alloc(5);header.writeUInt32BE(4096,0);header[4]=pub.length;
 const response=await fetch(record.endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),headers:{'Content-Encoding':'aes128gcm','Content-Type':'application/octet-stream',TTL:'3600',Authorization:await vapid(env,record.endpoint)},body:concat(salt,header,pub,cipher)});
 return response.status;
}
