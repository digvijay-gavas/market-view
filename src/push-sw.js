// Shows the alerts the collector PC pushes (ARC-0008). It caches nothing and reads no data.
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('push',event=>{
 let message={};try{message=event.data.json();}catch{}
 event.waitUntil(self.registration.showNotification(message.title||'Market View',{body:message.body||'',icon:new URL('icon-192.png',self.location.href).href,badge:new URL('badge-96.png',self.location.href).href,tag:message.tag||'market-view'}));
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 const page=new URL('../',self.location.href).href;
 event.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(open=>{const own=open.find(c=>c.url.startsWith(page));return own?own.focus():self.clients.openWindow(page);}));
});
