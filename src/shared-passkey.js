// Shared by the *-view apps; the master copy is view-back web/ (ARC-0002). Do not edit a copy.
// Unlock with the device's fingerprint, face or screen lock (ARC-0002). No server checks the passkey,
// so it has to make the key: its PRF secret encrypts the client ID and the short Google session kept
// on this device. Without the fingerprint the stored record cannot be read.
const b64=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes)));
const bytes=text=>Uint8Array.from(atob(text),c=>c.charCodeAt(0));
const random=n=>crypto.getRandomValues(new Uint8Array(n));

export async function passkeySupported(){
 try{return await globalThis.PublicKeyCredential?.isUserVerifyingPlatformAuthenticatorAvailable()===true;}catch{return false;}
}
// record: localStorage key. name: what the password manager shows. info: key-derivation label; it must
// never change for an app, or what is already on its devices no longer opens.
export function passkeyStore({record:RECORD,name,info}){
 function record(storage){
  try{const r=JSON.parse((storage??globalThis.localStorage).getItem(RECORD)||'null');return r?.version===1&&r.credentialId&&r.salt&&r.iv&&r.data?r:null;}catch{return null;}
 }
 const hasPasskey=({storage}={})=>Boolean(record(storage));
 function removePasskey({storage}={}){try{(storage??globalThis.localStorage).removeItem(RECORD);}catch{}}
 async function keyFrom(secret){
  const material=await crypto.subtle.importKey('raw',secret,'HKDF',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:new Uint8Array(0),info:new TextEncoder().encode(info)},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
 }
 async function secretOf(credentialId,salt,credentials){
  const found=await credentials.get({publicKey:{challenge:random(32),allowCredentials:[{type:'public-key',id:bytes(credentialId)}],userVerification:'required',extensions:{prf:{eval:{first:bytes(salt)}}}}});
  const secret=found?.getClientExtensionResults().prf?.results?.first;
  if(!secret)throw new Error('PASSKEY_NO_SECRET');
  return secret;
 }
 // handle: {key,credentialId,salt}. content: {clientId,session|null}.
 async function savePasskey(handle,content,{storage}={}){
  const iv=random(12),data=await crypto.subtle.encrypt({name:'AES-GCM',iv},handle.key,new TextEncoder().encode(JSON.stringify(content)));
  (storage??globalThis.localStorage).setItem(RECORD,JSON.stringify({version:1,credentialId:handle.credentialId,salt:handle.salt,iv:b64(iv),data:b64(data)}));
 }
 async function createPasskey(content,{storage,credentials=globalThis.navigator.credentials}={}){
  const salt=random(32);
  const made=await credentials.create({publicKey:{challenge:random(32),rp:{name},user:{id:random(16),name:name+' unlock',displayName:name+' unlock'},
   pubKeyCredParams:[{type:'public-key',alg:-7},{type:'public-key',alg:-257}],
   authenticatorSelection:{authenticatorAttachment:'platform',residentKey:'preferred',userVerification:'required'},extensions:{prf:{eval:{first:salt}}}}});
  const out=made.getClientExtensionResults().prf;
  if(!out?.enabled&&!out?.results?.first)throw new Error('PASSKEY_NO_SECRET');
  const credentialId=b64(made.rawId),secret=out.results?.first||await secretOf(credentialId,b64(salt),credentials);
  const handle={key:await keyFrom(secret),credentialId,salt:b64(salt)};
  await savePasskey(handle,content,{storage});
  return handle;
 }
 async function openPasskey({storage,credentials=globalThis.navigator.credentials}={}){
  const r=record(storage);if(!r)throw new Error('NO_PASSKEY');
  const handle={key:await keyFrom(await secretOf(r.credentialId,r.salt,credentials)),credentialId:r.credentialId,salt:r.salt};
  const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(r.iv)},handle.key,bytes(r.data));
  return {handle,content:JSON.parse(new TextDecoder().decode(plain))};
 }
 return {hasPasskey,removePasskey,createPasskey,openPasskey,savePasskey};
}
