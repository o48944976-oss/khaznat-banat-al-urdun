'use strict';
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('push',e=>{
 let data={title:'WESAM FASHION',body:'لديك تحديث جديد',url:'/'};
 try{data={...data,...e.data.json()}}catch{}
 let target='/';try{const u=new URL(data.url,self.location.origin);if(u.origin===self.location.origin)target=u.pathname+u.search}catch{}
 e.waitUntil(self.registration.showNotification(String(data.title).slice(0,100),{body:String(data.body).slice(0,180),icon:'/icon.png',data:{url:target},tag:'wesam-'+target}));
});
self.addEventListener('notificationclick',e=>{e.notification.close();const url=new URL(e.notification.data?.url||'/',self.location.origin);if(url.origin!==self.location.origin)return;
 e.waitUntil((async()=>{const clients=await self.clients.matchAll({type:'window',includeUncontrolled:true});if(clients.length){await clients[0].navigate(url.href);return clients[0].focus()}return self.clients.openWindow(url.href)})());
});
