// A stand-in for View Back Admin around the collector page (the real host lives in the private
// view-back repo, which CI does not have): the same paths, launch key, session cookie, origin and
// X-View-Back checks. For browser tests, opening the page also starts the session, as opening
// View Back Admin from its shortcut does.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import {collectorHandler} from '../automation/admin.mjs';

const HEADERS={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"};
const TYPES={html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8'};
const fail=(code,status)=>Object.assign(new Error(code),{status});
export function createAdminServer({service}){
 const key=randomBytes(16).toString('hex'),session=randomBytes(16).toString('hex'),handle=collectorHandler(service);
 const server=createServer(async(req,res)=>{
  const send=(status,data)=>{res.writeHead(status,{...HEADERS,'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data));};
  const origin='http://127.0.0.1:'+server.address().port,url=new URL(req.url,origin);
  const body=async(limit=65536)=>{if(req.headers['content-type']?.split(';')[0]!=='application/json')throw fail('JSON_REQUIRED',415);const parts=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>limit)throw fail('REQUEST_TOO_LARGE',413);parts.push(chunk);}try{return JSON.parse(Buffer.concat(parts).toString());}catch{throw fail('INVALID_JSON',400);}};
  try{
   if(req.headers.host!=='127.0.0.1:'+server.address().port)return send(403,{error:'LOCAL_HOST_REQUIRED'});
   if(url.pathname.startsWith('/bridge/')||url.pathname==='/runner')return await handle(req,res,{path:url.pathname,url,public:true,send,body});
   const asset=url.pathname==='/'?'index.html':/^\/([a-z-]+\.(?:html|js|css))$/.exec(url.pathname)?.[1];
   if(req.method==='GET'&&asset){res.writeHead(200,{...HEADERS,'Content-Type':TYPES[asset.split('.').pop()],...(asset==='index.html'?{'Set-Cookie':'view_back_admin='+session+'; HttpOnly; SameSite=Strict; Path=/'}:{})});return res.end(await readFile(new URL('../automation/admin-ui/'+asset,import.meta.url)));}
   if(req.method==='POST'&&req.headers.origin!==origin)return send(403,{error:'LOCAL_ORIGIN_REQUIRED'});
   if(req.method==='POST'&&url.pathname==='/api/session'){if(req.headers['x-admin-key']!==key)return send(403,{error:'ADMIN_SESSION_REQUIRED'});res.setHeader('Set-Cookie','view_back_admin='+session+'; HttpOnly; SameSite=Strict; Path=/');return send(200,{ready:true});}
   const cookie=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith('view_back_admin='))?.slice(16);
   if(cookie!==session||req.headers['x-view-back']!=='1')return send(403,{error:'ADMIN_SESSION_REQUIRED'});
   if(url.pathname.startsWith('/api/'))return await handle(req,res,{path:url.pathname,url,public:false,send,body});
   return send(404,{error:'NOT_FOUND'});
  }catch(error){return send(error.status||400,{error:error.message});}
 });
 return {server,key,get url(){return 'http://127.0.0.1:'+server.address().port;},async close(){await service.close?.();server.closeAllConnections();await new Promise(done=>server.close(done));}};
}
