// Web Push sent from this PC straight to the browser's push service: VAPID (RFC 8292) and payload
// encryption (RFC 8291, aes128gcm), with Node's own crypto. No server of ours. (ARC-0008)
import {createECDH,createCipheriv,createPrivateKey,hkdfSync,randomBytes,sign} from 'node:crypto';
const b64=buffer=>Buffer.from(buffer).toString('base64url');
const from=value=>Buffer.from(value,'base64url');
// The push services of the common browsers; a subscription naming any other host is not sent to.
const HOSTS=/(^|\.)(fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com|push\.apple\.com)$/;
export function allowedEndpoint(value){
 try{const u=new URL(value);return u.protocol==='https:'&&!u.port&&!u.username&&HOSTS.test(u.hostname);}catch{return false;}
}
export function vapidKeys(){
 const ecdh=createECDH('prime256v1');ecdh.generateKeys();
 return {publicKey:b64(ecdh.getPublicKey()),privateKey:b64(ecdh.getPrivateKey())};
}
export function vapidHeader(endpoint,keys,now=new Date()){
 const pub=from(keys.publicKey),part=o=>b64(JSON.stringify(o));
 const data=part({typ:'JWT',alg:'ES256'})+'.'+part({aud:new URL(endpoint).origin,exp:Math.floor(now/1000)+3600,sub:'https://github.com'});
 const key=createPrivateKey({format:'jwk',key:{kty:'EC',crv:'P-256',d:keys.privateKey,x:b64(pub.subarray(1,33)),y:b64(pub.subarray(33,65))}});
 return 'vapid t='+data+'.'+b64(sign('sha256',Buffer.from(data),{key,dsaEncoding:'ieee-p1363'}))+', k='+keys.publicKey;
}
export function encrypt(subscription,text,{salt=randomBytes(16),server}={}){
 const client=from(subscription.keys.p256dh),auth=from(subscription.keys.auth);
 const ecdh=createECDH('prime256v1');if(server)ecdh.setPrivateKey(server);else ecdh.generateKeys();
 const pub=ecdh.getPublicKey(),hkdf=(ikm,s,info,n)=>Buffer.from(hkdfSync('sha256',ikm,s,info,n));
 const ikm=hkdf(ecdh.computeSecret(client),auth,Buffer.concat([Buffer.from('WebPush: info\0'),client,pub]),32);
 const cipher=createCipheriv('aes-128-gcm',hkdf(ikm,salt,'Content-Encoding: aes128gcm\0',16),hkdf(ikm,salt,'Content-Encoding: nonce\0',12));
 const body=Buffer.concat([cipher.update(Buffer.concat([Buffer.from(text),Buffer.from([2])])),cipher.final(),cipher.getAuthTag()]);
 const head=Buffer.alloc(5);head.writeUInt32BE(4096,0);head[4]=pub.length;
 return Buffer.concat([salt,head,pub,body]);
}
// 'sent', 'gone' (the subscription has ended) or 'failed'.
export async function sendPush(subscription,message,keys,{fetcher=fetch}={}){
 if(!allowedEndpoint(subscription?.endpoint))return 'failed';
 try{
  const response=await fetcher(subscription.endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(20000),
   headers:{Authorization:vapidHeader(subscription.endpoint,keys),'Content-Encoding':'aes128gcm','Content-Type':'application/octet-stream',TTL:'3600',Urgency:'high'},
   body:encrypt(subscription,JSON.stringify(message))});
  return response.ok?'sent':[404,410].includes(response.status)?'gone':'failed';
 }catch{return 'failed';}
}
