// A stand-in for View Back Admin around the collector page (the real host lives in the private
// view-back repo, which CI does not have): the same paths, launch key, session cookie, origin and
// X-View-Back checks, and the described page's API (api/page, api/status, api/action with declared
// actions only). Browser tests use the real View Back (browserHost) when ../view-back is present.
import {createServer} from 'node:http';
import {randomBytes} from 'node:crypto';
import {collectorHandler} from '../automation/admin.mjs';
import {PAGE,pageStatus,pageAction} from '../automation/admin-page.mjs';

const HEADERS={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"};
const TYPES={html:'text/html; charset=utf-8'};
const fail=(code,status)=>Object.assign(new Error(code),{status});
export function createAdminServer({service}){
 const key=randomBytes(16).toString('hex'),session=randomBytes(16).toString('hex'),handle=collectorHandler(service);
 const declared=new Set(PAGE.sections.flatMap(s=>[...(s.actions||[]),...(s.item?.actions||[])]).map(a=>a.id));
 const server=createServer(async(req,res)=>{
  const send=(status,data)=>{res.writeHead(status,{...HEADERS,'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data));};
  const origin='http://127.0.0.1:'+server.address().port,url=new URL(req.url,origin);
  const body=async(limit=65536)=>{if(req.headers['content-type']?.split(';')[0]!=='application/json')throw fail('JSON_REQUIRED',415);const parts=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>limit)throw fail('REQUEST_TOO_LARGE',413);parts.push(chunk);}try{return JSON.parse(Buffer.concat(parts).toString());}catch{throw fail('INVALID_JSON',400);}};
  try{
   if(req.headers.host!=='127.0.0.1:'+server.address().port)return send(403,{error:'LOCAL_HOST_REQUIRED'});
   if(url.pathname.startsWith('/bridge/')||url.pathname==='/runner')return await handle(req,res,{path:url.pathname,url,public:true,send,body});
   if(req.method==='GET'&&url.pathname==='/'){res.writeHead(200,{...HEADERS,'Content-Type':TYPES.html});return res.end('<!doctype html><title>View Back (test stand-in)</title><p>The page is drawn by View Back.</p>');}
   if(req.method==='POST'&&req.headers.origin!==origin)return send(403,{error:'LOCAL_ORIGIN_REQUIRED'});
   if(req.method==='POST'&&url.pathname==='/api/session'){if(req.headers['x-admin-key']!==key)return send(403,{error:'ADMIN_SESSION_REQUIRED'});res.setHeader('Set-Cookie','view_back_admin='+session+'; HttpOnly; SameSite=Strict; Path=/');return send(200,{ready:true});}
   const cookie=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith('view_back_admin='))?.slice(16);
   if(cookie!==session||req.headers['x-view-back']!=='1')return send(403,{error:'ADMIN_SESSION_REQUIRED'});
   if(req.method==='GET'&&url.pathname==='/api/page')return send(200,{page:PAGE});
   if(req.method==='GET'&&url.pathname==='/api/status')return send(200,pageStatus(await service.status()));
   if(req.method==='POST'&&url.pathname==='/api/action'){const {action,...input}=await body(32768);if(!declared.has(action))return send(400,{error:'UNKNOWN_ACTION'});return send(200,{ok:true,result:await pageAction(service,action,input)??null});}
   if(url.pathname.startsWith('/api/'))return await handle(req,res,{path:url.pathname,url,public:false,send,body});
   return send(404,{error:'NOT_FOUND'});
  }catch(error){return send(error.status||400,{error:error.message});}
 });
 return {server,key,get url(){return 'http://127.0.0.1:'+server.address().port;},async close(){await service.close?.();server.closeAllConnections();await new Promise(done=>server.close(done));}};
}

// Whether the private View Back repo is next to this one (never in CI): browser tests need its page.
import {existsSync} from 'node:fs';
import {fileURLToPath as toPath} from 'node:url';
const viewBackDir = process.env.VIEW_BACK_DIR ?? toPath(new URL('../../view-back/', import.meta.url));
export const viewBackAvailable = existsSync(viewBackDir + '/lib/admin.mjs') || existsSync(viewBackDir + 'lib/admin.mjs');

// The real View Back Admin (../view-back or VIEW_BACK_DIR) with this collector module on a synthetic
// service, for browser tests: the page is View Back's own renderer. The page URL opens a session.
export async function browserHost({service}){
 const {resolve}=await import('node:path'),{pathToFileURL}=await import('node:url');
 const base=process.env.VIEW_BACK_DIR?pathToFileURL(resolve(process.env.VIEW_BACK_DIR)+'/').href:new URL('../../view-back/',import.meta.url).href;
 const [{createAdminServer:viewBack},{Host}]=await Promise.all([import(base+'lib/admin.mjs'),import(base+'lib/host.mjs')]);
 const module={name:'market-view',title:'Market View collector',path:'.',admin:async()=>({page:PAGE,status:async()=>pageStatus(await service.status()),action:(id,input)=>pageAction(service,id,input),public:['/bridge/','/runner'],handle:collectorHandler(service)})};
 const host=new Host({dir:'X:/synthetic',auth:{status:async()=>({connected:true,account:'synthetic@example.com'})},modules:async()=>[module],scheduler:{installed:async()=>null,apply:async()=>({})},ensure:async()=>{}});
 const app=viewBack({host,key:'synthetic-key',port:0,repo:'X:/synthetic'});
 await new Promise(done=>app.server.listen(0,'127.0.0.1',done));
 const url='http://127.0.0.1:'+app.server.address().port;
 return {url,page:url+'/m/market-view/',key:'synthetic-key',async open(page){const session=page.waitForResponse(r=>r.url().endsWith('/api/session'));await page.goto(url+'/#synthetic-key');await session;await page.goto(url+'/m/market-view/');},close:()=>app.close()};
}
