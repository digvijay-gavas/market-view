import test from 'node:test';
import assert from 'node:assert/strict';
import {createECDH,createDecipheriv,hkdfSync,randomBytes,createPublicKey,verify} from 'node:crypto';
import {evaluate,stillHolds,turningLevels,moment,validSignals,SIGNALS_FILE,PUSH_FILE} from '../src/signals.js';
import {checkSignals} from '../automation/signals.mjs';
import {vapidKeys,vapidHeader,encrypt,sendPush,allowedEndpoint} from '../automation/push.mjs';
import {COMMENTS_FILE} from '../src/comments.js';
import {TRENDS_FILE} from '../src/trends.js';

const bar=(close,i)=>({date:'d'+i,high:close+1,low:close-1,close});
// Flat at 100, a fall to 90 a month ago, back up to the average: turning, near its averages.
const turning=()=>[...Array(220).fill(100),...Array(10).fill(100),90,...Array(18).fill(96),95,96,97,98,99,100].map(bar);

test('a buy signal needs a level near and a turn; no new low',()=>{
 const found=evaluate('buy',turning(),100);
 assert.equal(found.kind,'buy');assert.ok(Math.abs(100/found.level.price-1)<=.03);
 const falling=turning();falling.at(-1).low=80;
 assert.equal(evaluate('buy',falling,100),null);
 assert.equal(evaluate('buy',turning(),130),null);
 assert.equal(evaluate('exit',turning(),100),null);
});
test('an exit signal is the mirror, an average only from below',()=>{
 const bars=turning().map(b=>({...b,high:200-b.low,low:200-b.high,close:200-b.close}));
 assert.equal(evaluate('exit',bars,100)?.kind,'exit');
 assert.equal(evaluate('buy',bars,100),null);
});
test('support is where lows turned twice; a signal holds inside its zone',()=>{
 const bars=[...Array(20).fill(100),90,...Array(20).fill(100),90.5,...Array(20).fill(100)].map(bar);
 assert.equal(turningLevels(bars,'low')[0],89.25);
 const signal={kind:'buy',level:{price:100}};
 assert.equal(stillHolds(signal,105),true);assert.equal(stillHolds(signal,96),false);assert.equal(stillHolds(signal,107),false);
 assert.equal(moment('buy',{low:99.5,high:104},100),'Near today’s low so far');
});

function memory(files){return {rootId:'r',children:async()=>Object.keys(files).map(name=>({name})),readJSON:async f=>structuredClone(files[f.name]),jsonFile:async(name,_,doc)=>{files[name]=structuredClone(doc);}};}
test('one time for every planned holding; Claude and the alert only when a signal appears',async()=>{
 const files={[TRENDS_FILE]:{stocks:{'example-works':{symbol:'EX',exchange:'NSE'},'example-mills':{symbol:'EM',exchange:'NSE'},'no-plan':{symbol:'NP',exchange:'NSE'}}},
  [COMMENTS_FILE]:{version:1,notes:[],plans:[{slug:'example-works',plan:'buy',at:'1'},{slug:'example-mills',plan:'exit',at:'1'}]},
  [PUSH_FILE]:{version:1,subscriptions:[{endpoint:'x',keys:{}}]}};
 const asked=[],pushed=[];let now=new Date('2027-01-05T05:00:00Z');
 const run=()=>checkSignals(memory(files),{keys:{publicKey:'K'},now:()=>now,
  bars:async m=>{if(m.symbol==='EM')throw new Error('PRICE_HTTP_500');return {bars:turning(),price:100,name:'Example Works'};},
  ask:async r=>{asked.push(r.content[0].text);return {agree:true,why:'It turned.'};},push:async(_,m)=>{pushed.push(m);return 'sent';}});
 const first=await run();
 assert.deepEqual([first.planned,first.signals,first.sent],[2,1,1]);
 const doc=validSignals(files[SIGNALS_FILE]);
 assert.equal(doc.checkedAt,now.toISOString());assert.equal(doc.stocks.get('example-mills').error,'PRICE_HTTP_500');
 assert.equal(doc.stocks.get('example-works').signal.ai.agree,true);assert.equal(doc.history[0].ai.why,'It turned.');
 assert.match(pushed[0].title,/Example Works: Buy more/);assert.doesNotMatch(asked[0],/qty|quantity|invested/);
 now=new Date(+now+300000);await run();
 assert.equal(asked.length,1);assert.equal(pushed.length,1);assert.equal(files[SIGNALS_FILE].checkedAt,now.toISOString());assert.equal(files[SIGNALS_FILE].history.length,1);
});

test('a push can be read only by the device, and is signed for its push service',async()=>{
 const device=createECDH('prime256v1');device.generateKeys();const auth=randomBytes(16);
 const sub={endpoint:'https://fcm.googleapis.com/fcm/send/abc',keys:{p256dh:device.getPublicKey().toString('base64url'),auth:auth.toString('base64url')}};
 const body=encrypt(sub,'hello'),salt=body.subarray(0,16),server=body.subarray(21,86),data=body.subarray(86);
 const hkdf=(k,s,i,n)=>Buffer.from(hkdfSync('sha256',k,s,i,n));
 const ikm=hkdf(device.computeSecret(server),auth,Buffer.concat([Buffer.from('WebPush: info\0'),device.getPublicKey(),server]),32);
 const d=createDecipheriv('aes-128-gcm',hkdf(ikm,salt,'Content-Encoding: aes128gcm\0',16),hkdf(ikm,salt,'Content-Encoding: nonce\0',12));
 d.setAuthTag(data.subarray(-16));
 assert.equal(Buffer.concat([d.update(data.subarray(0,-16)),d.final()]).toString(),'hello\x02');
 const keys=vapidKeys(),[,jwt]=/^vapid t=([^,]+), k=/.exec(vapidHeader(sub.endpoint,keys)),[head,claims,signature]=jwt.split('.'),pub=Buffer.from(keys.publicKey,'base64url');
 const key=createPublicKey({format:'jwk',key:{kty:'EC',crv:'P-256',x:pub.subarray(1,33).toString('base64url'),y:pub.subarray(33).toString('base64url')}});
 assert.equal(verify('sha256',Buffer.from(head+'.'+claims),{key,dsaEncoding:'ieee-p1363'},Buffer.from(signature,'base64url')),true);
 assert.equal(allowedEndpoint('https://evil.example.com/x'),false);
 assert.equal(await sendPush(sub,{title:'t'},keys,{fetcher:async()=>({ok:false,status:410})}),'gone');
});
