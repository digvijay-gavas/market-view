import {randomBytes,createHash,timingSafeEqual} from 'node:crypto';
import {join} from 'node:path';
import {Vault,atomicJSON} from './vault.mjs';
import {readJSON,lock,validateConfig} from './worker.mjs';
import {ist,marketOpen} from './schedule.mjs';
import {validateProgressive} from '../src/progressive.js';
import {queuedCapture,captureOperation} from './capture-operation.mjs';
import {plannedExtras,acceptExtras,pnlIfChanged,noteQuantityChange} from './extras.mjs';
const hash=s=>createHash('sha256').update(s).digest('hex');
const fail=code=>{throw new Error(code);};
const same=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const codes=new Set(['AUTH_REQUIRED','PIN_REQUIRED','PIN_REJECTED','PIN_INPUT_CHANGED','PIN_CHECK_REQUIRED','PARTIAL_HOLDINGS','HOLDINGS_TIMEOUT','GROWW_UNAVAILABLE']);
export class ExtensionBridge{
 constructor(home,deps={}){this.home=home;this.codes=new Map();this.deps={openVault:()=>new Vault(home).open(),readJSON,atomicJSON,lock:()=>lock(home),now:()=>new Date(),afterCapture:async()=>{},...deps};}
 pending(account){return [...this.codes.values()].some(p=>p.account===account&&p.expires>+this.deps.now());}
 async activateMode(){return this.locked(async()=>{const {config}=await this.context();config.collectionMode='extension';await this.deps.atomicJSON(join(this.home,'config.json'),config);});}
 async locked(fn){const release=await this.deps.lock();if(!release)fail('COLLECTOR_BUSY');try{return await fn();}finally{await release();}}
 async context(){return {config:validateConfig(await this.deps.readJSON(join(this.home,'config.json'),null)),vault:await this.deps.openVault(),now:this.deps.now()};}
 async createPair({account}){return this.locked(async()=>{
  const {config,now}=await this.context();if(!config.accounts.some(a=>a.id===account))fail('UNKNOWN_ACCOUNT');
  for(const [key,item]of this.codes)if(item.account===account||item.expires<+now)this.codes.delete(key);
  const code=randomBytes(10).toString('hex').toUpperCase(),expires=+now+600000;this.codes.set(hash(code),{account,expires});return {code,expiresAt:new Date(expires).toISOString()};
 });}
 async revoke({account}){return this.locked(async()=>{const {config,vault}=await this.context();const entry=config.accounts.find(a=>a.id===account);if(!entry)fail('UNKNOWN_ACCOUNT');const secret=vault.data.accounts[account];if(secret){delete secret.extension;secret.bound=false;}entry.captureMode='extension';await vault.save();await this.deps.atomicJSON(join(this.home,'config.json'),config);for(const [key,item]of this.codes)if(item.account===account)this.codes.delete(key);});}
 // Next capture for this account also runs the given extras regardless of their schedule.
 async forceExtras(account,extras){return this.locked(async()=>{const {vault}=await this.context(),ext=vault.data.accounts[account]?.extension;if(!ext?.confirmed)fail('EXTENSION_NOT_PAIRED');ext.forceExtras={...ext.forceExtras,...extras};await vault.save();});}
 async requestCapture({account}){return this.locked(async()=>{const {vault,now}=await this.context(),ext=vault.data.accounts[account]?.extension;if(!ext?.confirmed)fail('EXTENSION_NOT_PAIRED');const current=captureOperation(ext,now);if(['queued','running'].includes(current?.phase))return current;ext.operation=queuedCapture(now);ext.manualRequestedAt=now.toISOString();ext.retryAt=null;ext.lastError=null;ext.request=null;await vault.save();return captureOperation(ext,now);});}
 async prepareManaged(account,{scheduled=false}={}){return this.locked(async()=>{const {vault,now}=await this.context(),ext=vault.data.accounts[account]?.extension;if(!ext?.confirmed)fail('EXTENSION_NOT_PAIRED');ext.extrasScheduled=scheduled===true;ext.operation=queuedCapture(now);ext.operation.managed=true;ext.runnerTicket=randomBytes(24).toString('hex');ext.manualRequestedAt=now.toISOString();ext.request=null;ext.retryAt=null;ext.lastError=null;await vault.save();return {extensionId:ext.extensionId,ticket:ext.runnerTicket,operationId:ext.operation.id};});}
 async finishManaged(account,id,error,errorStage='capture'){return this.locked(async()=>{const {vault,now}=await this.context(),ext=vault.data.accounts[account]?.extension;if(ext?.operation?.id!==id)return;if(error)Object.assign(ext.operation,{phase:'failed',error,errorStage,completedAt:now.toISOString()});delete ext.runnerTicket;ext.manualRequestedAt=null;await vault.save();});}
 async settleCapture(account,id){
  const initial=await this.deps.openVault();if(initial.data.accounts[account]?.extension?.operation?.managed)return;
  let result,error;try{result=await this.deps.afterCapture(account,id);}catch(e){error=/^[A-Z_]+$/.test(e.message||'')?e.message:'DRIVE_SYNC_FAILED';}
  await this.locked(async()=>{const {vault,now}=await this.context(),ext=vault.data.accounts[account]?.extension,op=ext?.operation;if(!op||op.id!==id||op.phase==='succeeded')return;
   if(error){Object.assign(op,{phase:'failed',error,errorStage:'publish',completedAt:now.toISOString()});}
   else if(result?.ran&&result.state?.positions?.[account]?.capturedAt===ext.capture?.capturedAt){Object.assign(op,{phase:'succeeded',completedAt:now.toISOString(),publishState:'published'});}
   else op.publishState=result?.pending?'awaiting-drive':'awaiting-worker';await vault.save();
  }).catch(()=>{});
 }
 async pair(input,extensionId){return this.locked(async()=>{
  const {config,vault,now}=await this.context();if(typeof input.code!=='string'||typeof input.clientId!=='string'||!/^[a-f0-9-]{36}$/.test(input.clientId))fail('PAIRING_INVALID');
  const digest=hash(input.code.toUpperCase().replaceAll(' ','')),pending=this.codes.get(digest);if(!pending||pending.expires<+now)fail('PAIRING_EXPIRED');
  const token=randomBytes(32).toString('base64url'),secret=vault.data.accounts[pending.account]||={};
  secret.extension={tokenHash:hash(token),clientId:input.clientId,extensionId,confirmed:false,pairedAt:now.toISOString()};
  const entry=config.accounts.find(a=>a.id===pending.account);if(!entry)fail('UNKNOWN_ACCOUNT');entry.captureMode='extension';config.collectionMode='extension';secret.bound=false;
  await vault.save();await this.deps.atomicJSON(join(this.home,'config.json'),config);this.codes.delete(digest);return {token,account:pending.account,confirmed:false};
 });}
 async authenticated(input,extensionId,token){
  if(typeof token!=='string'||token.length>100||typeof input.account!=='string')fail('EXTENSION_AUTH_REQUIRED');
  const ctx=await this.context(),secret=ctx.vault.data.accounts[input.account],ext=secret?.extension;
  if(!ext||!same(ext.tokenHash,hash(token))||ext.clientId!==input.clientId||ext.extensionId!==extensionId)fail('EXTENSION_AUTH_REQUIRED');
  const entry=ctx.config.accounts.find(a=>a.id===input.account);if(!entry||entry.enabled===false)fail('EXTENSION_AUTH_REQUIRED');return {...ctx,secret,ext,entry};
 }
 request(ext,input,now){if(!ext.confirmed)fail('EXTENSION_NOT_CONFIRMED');if(!ext.request||ext.request.id!==input.requestId||Date.parse(ext.request.expiresAt)<+now)fail('CAPTURE_REQUEST_EXPIRED');}
 async call(action,input,extensionId,token){
  if(action==='pair')return this.pair(input,extensionId);
  let accepted=null;
  const response=await this.locked(async()=>{
   const {config,vault,now,secret,ext,entry}=await this.authenticated(input,extensionId,token);
   if(action==='confirm'){
    if(input.confirmed!==true)fail('ACCOUNT_CONFIRMATION_REQUIRED');ext.confirmed=true;secret.bound=true;secret.pinAttemptPending=false;ext.manualRequestedAt=now.toISOString();ext.retryAt=null;entry.captureMode='extension';
    await vault.save();await this.deps.atomicJSON(join(this.home,'config.json'),config);return {account:input.account,confirmed:true};
   }
   if(action==='poll'){
    // Which extension build this profile runs, so the admin board can show a stale copy.
    if(typeof input.version==='string'&&/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(input.version))ext.extensionVersion=input.version;
    // The version built into the running script; copies before 1.5.8 send none.
    if(typeof input.build==='string'&&/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(input.build))ext.extensionBuild=input.build;else delete ext.extensionBuild;
    if(!ext.confirmed)return {action:'confirm',account:input.account};
    if((input.runnerTicket&&!same(ext.runnerTicket,input.runnerTicket))||(ext.runnerTicket&&(!same(ext.runnerTicket,input.runnerTicket)||captureOperation(ext,now)?.phase==='failed')))return {action:'idle',reason:'MANAGED_RUN_PENDING',account:input.account};
    if(['queued','running'].includes(ext.operation?.phase)&&captureOperation(ext,now)?.phase==='failed'){ext.operation=captureOperation(ext,now);ext.manualRequestedAt=null;ext.request=null;}
    const manual=input.manual===true||Boolean(ext.manualRequestedAt),calendar=config.calendar||await this.deps.readJSON(new URL('calendar.json',import.meta.url));
    const market=marketOpen(now,calendar,config.schedule);
    if(!manual&&(!config.enabled||!market.open))return {action:'idle',reason:!config.enabled?'PAUSED':market.reason,account:input.account};
    if(!manual&&Date.parse(ext.retryAt||'')>+now)return {action:'idle',reason:ext.lastError||'RETRY_LATER',account:input.account};
    if(!manual&&ext.capture&&ist(new Date(ext.capture.capturedAt)).day===ist(now).day)return {action:'idle',reason:'POSITIONS_CURRENT',account:input.account};
    // A scheduled daily capture keeps the normal extras cadence (BM daily, P&L weekly); only a person's request refreshes early.
    const extras=plannedExtras(config,input.account,ext,now,manual&&!ext.extrasScheduled);
    const ifChanged=pnlIfChanged(config,ext,extras);if(ifChanged)extras.pnlIfChanged=ifChanged;
    // Each extra (BM page, P&L download) gets its own time on top of the holdings capture.
    if(!ext.request||Date.parse(ext.request.expiresAt)<+now)ext.request={id:randomBytes(24).toString('base64url'),issuedAt:now.toISOString(),expiresAt:new Date(+now+180000+120000*(extras.smallcases.length+(extras.pnl||extras.pnlIfChanged?1:0)+(extras.dividends?1:0))).toISOString(),extras};
    if(!['queued','running'].includes(ext.operation?.phase))ext.operation=queuedCapture(now);
    Object.assign(ext.operation,{phase:'running',startedAt:ext.operation.startedAt||now.toISOString(),deadlineAt:ext.request.expiresAt,captureRequestId:ext.request.id});
    await vault.save();return {action:'capture',account:input.account,requestId:ext.request.id,expiresAt:ext.request.expiresAt,...(ext.request.extras||{smallcases:[],pnl:false,dividends:false}),dividendPin:true};
   }
   this.request(ext,input,now);
   if(action==='unlock'){
    // The dividend reports page may ask again after holdings: one more issue, for that page only.
    // A pending attempt is acceptable only if it is this request's own (holdings were then read).
    if(input.purpose==='dividends'){
     if(!ext.request.extras?.dividends||ext.request.dividendPinIssued||secret.pinAttemptPending&&!ext.request.pinIssued)fail('PIN_CHECK_REQUIRED');if(!/^\d{4}$/.test(secret.pin||''))fail('PIN_REQUIRED');
     secret.pinAttemptPending=true;ext.request.dividendPinIssued=true;await vault.save();return {pin:secret.pin};
    }
    if(secret.pinAttemptPending||ext.request.pinIssued)fail('PIN_CHECK_REQUIRED');if(!/^\d{4}$/.test(secret.pin||''))fail('PIN_REQUIRED');
    secret.pinAttemptPending=true;ext.request.pinIssued=true;await vault.save();return {pin:secret.pin};
   }
   if(action==='result'){
    if(!Array.isArray(input.rows)||input.rows.length>2000||input.rows.length===0&&input.emptyVerified!==true)fail('PARTIAL_HOLDINGS');
    const captured=Date.parse(input.capturedAt);if(!Number.isFinite(captured)||captured< Date.parse(ext.request.issuedAt)-5000||captured>+now+300000)fail('CAPTURE_TIME_INVALID');
    const fields=['groww_slug','name','qty','invested','avg_price','reference_price','reference_value','exchange','symbol'];
    // Exchange symbols are kept only when well-formed (they feed the live price lookup).
    for(const r of input.rows)if(r&&(!['NSE','BSE'].includes(r.exchange)||typeof r.symbol!=='string'||!/^[A-Z0-9&_.-]{1,24}$/.test(r.symbol))){delete r.exchange;delete r.symbol;}
    const rows=input.rows.map(r=>Object.fromEntries(fields.filter(k=>r[k]!==undefined).map(k=>[k,r[k]])));validateProgressive({dataset:'portfolio.positions',tables:{positions:rows}});
    noteQuantityChange(ext,rows,now);const extrasResult=await acceptExtras(ext,input.extras,ext.request.extras,now);
    ext.capture={rows,capturedAt:new Date(captured).toISOString(),requestId:ext.request.id};ext.request=null;ext.manualRequestedAt=null;ext.lastError=null;ext.retryAt=null;
    // A PIN the reports page rejected stays guarded: no further automatic PIN use until checked.
    secret.pinAttemptPending=input.extras?.dividends?.error==='PIN_REJECTED';
    ext.operation||=queuedCapture(now);Object.assign(ext.operation,{phase:'captured',captureRequestId:ext.capture.requestId,capturedAt:ext.capture.capturedAt,positions:rows.length,error:null,publishState:'pending',deadlineAt:new Date(+now+600000).toISOString()});
    const state=await this.deps.readJSON(join(this.home,'state.json'),{});if(state.blocked)delete state.blocked[input.account];await vault.save();await this.deps.atomicJSON(join(this.home,'state.json'),state);accepted={account:input.account,id:ext.operation.id};return {accepted:true,positions:rows.length,capturedAt:ext.capture.capturedAt,...extrasResult};
   }
   if(action==='error'){
    const extrasResult=input.extras?await acceptExtras(ext,input.extras,ext.request.extras,now):{};if(input.extras&&(ext.pendingExtras?.pnl||ext.pendingExtras?.bm?.length||ext.pendingExtras?.dividends))accepted={account:input.account,id:ext.operation?.id,extrasOnly:true};
    ext.lastError=codes.has(input.code)?input.code:'GROWW_UNAVAILABLE';
    // Holdings rows were on screen, so Groww accepted any PIN entered in this capture.
    if(ext.lastError==='PARTIAL_HOLDINGS')secret.pinAttemptPending=false;
    // Counts/position only, so the admin board can say why a holdings read was rejected.
    const d=input.detail,int=x=>Number.isInteger(x)&&x>=0&&x<5000?x:null;ext.lastErrorDetail=d&&typeof d==='object'&&['row-format','row-link','count-mismatch','no-rows'].includes(d.reason)?{reason:d.reason,row:int(d.row),rows:int(d.rows),expected:int(d.expected),at:now.toISOString()}:null;ext.retryAt=new Date(+now+(['AUTH_REQUIRED','PIN_REJECTED','PIN_CHECK_REQUIRED'].includes(ext.lastError)?3600000:600000)).toISOString();if(ext.operation)Object.assign(ext.operation,{phase:'failed',error:ext.lastError,errorStage:'capture',completedAt:now.toISOString()});ext.request=null;ext.manualRequestedAt=null;await vault.save();return {recorded:true,...extrasResult};
   }
   fail('UNKNOWN_BRIDGE_ACTION');
  });
  if(accepted)Promise.resolve().then(()=>this.settleCapture(accepted.account,accepted.id)).catch(()=>{});return response;
 }
}
