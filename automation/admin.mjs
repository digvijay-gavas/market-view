// Collector Admin as a page of View Back Admin (ARC-0004): http://127.0.0.1:5186/m/market-view/.
// View Back owns the port, the launcher, the session and the Google login; this module answers its
// own API (behind View Back's session) and two public paths the Chrome extension uses at the same
// port as before: /runner (the collection window) and /bridge/* (authenticated by pairing tokens).
import {readFile} from 'node:fs/promises';
import {defaultHome,outsideRepo} from './vault.mjs';
import {protectHome} from './cli.mjs';
import {AdminService,safeCode} from './admin-service.mjs';

const MAX_BODY=32768;
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Cross-Origin-Resource-Policy':'same-origin','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"};
export function collectorHandler(service){
 return async(req,res,{path,url,send,body})=>{
  const bodyJSON=(_req,limit=MAX_BODY)=>body(limit);
  try{
   if(path.startsWith('/bridge/')){
    const extensionOrigin=req.headers.origin,extensionId=req.headers['x-market-extension']||extensionOrigin?.split('://')[1];
    if(!/^[a-p]{32}$/.test(extensionId||'')||extensionOrigin&&extensionOrigin!=='chrome-extension://'+extensionId)return send(403,{error:'EXTENSION_ORIGIN_REQUIRED'});
    if(extensionOrigin)res.setHeader('Access-Control-Allow-Origin',extensionOrigin);
    if(req.method==='OPTIONS'){res.writeHead(204,{...headers,'Access-Control-Allow-Methods':'POST','Access-Control-Allow-Headers':'Content-Type, X-Market-Extension, Authorization','Vary':'Origin'});res.end();return;}
    if(req.method!=='POST'||req.headers['x-market-extension']!==extensionId||req.headers['content-type']?.split(';')[0]!=='application/json')return send(403,{error:'EXTENSION_ORIGIN_REQUIRED'});
    if(Number(req.headers['content-length']||0)>2*1048576)return send(413,{error:'REQUEST_TOO_LARGE'});
    const action=path.slice('/bridge/'.length);if(!['pair','confirm','poll','unlock','result','error','script-wait','script-result'].includes(action))return send(404,{error:'NOT_FOUND'});
    const input=await bodyJSON(req,2*1048576),token=req.headers.authorization?.replace(/^Bearer /,'');
    // Every bridge answer carries the extension version on disk; an older loaded copy reloads itself.
    const latestExtension=await readFile(new URL('../extension/manifest.json',import.meta.url),'utf8').then(t=>JSON.parse(t).version).catch(()=>null);
    const reply=(data)=>send(200,data&&typeof data==='object'&&!Array.isArray(data)?{...data,latestExtension}:data);
    // Developer script runner: the paired extension fetches jobs for its own account and returns results.
    if(action.startsWith('script-')){
     await service.bridge.authenticated(input,extensionId,token);  // read-only check; no collector lock (runs may hold it)
     return reply(action==='script-wait'?await service.scripts.take(input.account,15000):service.scripts.complete(input.account,input));
    }
    return reply(await service.bridge.call(action,input,extensionId,token));
   }
   if(req.method==='GET'&&path==='/runner'){res.writeHead(200,{...headers,'Content-Type':'text/html; charset=utf-8'});res.end(await readFile(new URL('admin-ui/runner.html',import.meta.url)));return;}
   if(req.method==='GET'&&path==='/api/status')return send(200,await service.status());
   // Script runner (admin session only): switch on/off for a while, submit a script, read a result.
   if(req.method==='GET'&&path==='/api/script')return send(200,service.scripts.get(url.searchParams.get('id')));
   if(req.method==='POST'&&path==='/api/script'){
    const input=await bodyJSON(req,256*1024);
    if(input.op==='enable')return send(200,service.scripts.enable(input.minutes??30));
    if(input.op==='disable')return send(200,service.scripts.disable());
    if(input.op==='run'){const config=await service.configured();return send(200,service.scripts.submit(input,config.accounts.filter(a=>a.enabled!==false).map(a=>a.id)));}
    return send(400,{error:'UNKNOWN_ACTION'});
   }
   if(req.method==='POST'&&path==='/api/action'){
    const input=await bodyJSON(req),actions={initialize:'initialize',pin:'savePin','add-account':'addAccount',folder:'saveRoot',enroll:'enroll',confirm:'confirm',cancel:'cancel',start:'startSchedule',pause:'pause',fetch:'fetchNow','reconcile-all':'reconcileAll',frequency:'saveFrequency','open-account-chrome':'openAccountChrome','pair-extension':'pairExtension','revoke-extension':'revokeExtension','capture-extension':'requestExtensionCapture','save-bm':'saveBm','capture-bm':'captureBm','capture-dividends':'captureDividends'};
    if(!Object.hasOwn(actions,input.action))return send(400,{error:'UNKNOWN_ACTION'});
    const result=await service[actions[input.action]](input);return send(200,{ok:true,job:result?.type?result:undefined,operation:input.action==='capture-extension'&&!result?.type?result:undefined,pairing:result?.code?result:undefined});
   }
   return send(404,{error:'NOT_FOUND'});
  }catch(error){return send(error.status||400,{error:safeCode(error)});}
 };
}
// The module's View Back page. One AdminService per View Back Admin process.
export async function collectorAdmin(ctx,{home=defaultHome(),service}={}){
 home=outsideRepo(home);await protectHome(home);service??=new AdminService(home);
 return {ui:new URL('admin-ui/',import.meta.url),public:['/bridge/','/runner'],service,handle:collectorHandler(service),close:()=>service.close?.()};
}
