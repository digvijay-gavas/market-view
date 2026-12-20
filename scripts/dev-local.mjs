// Local developer mode: the real viewer (live from src/, no build) with Google sign-in bypassed, for
// the developer only. Drive calls go through this server with View Back's Google login
// (ctx.dev.googleProxy), so no OAuth popup is needed and the browser never holds a real token.
// Bound to 127.0.0.1 only. Never deployed: the production build does not include this file.
//
//   npm run dev:local                      http://127.0.0.1:5174/  (view-back dev market-view)
//   npm run dev:local -- --write           allow saving the shared dashboard cache (off by default:
//                                          dev code must not overwrite the cache production reads)
//   MV_DEV_LATENCY=600 npm run dev:local   add ~600 ms per Drive call (to feel production speed)
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {PRICE_PROXY_URL} from '../src/config.js';

const root=resolve(fileURLToPath(new URL('../',import.meta.url)));
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml'};

// Runs before app.js: a stand-in for Google Identity Services, plus a fetch shim that sends
// googleapis.com calls to this server. The browser never holds a real Google token.
const stub=cacheWrite=>`(()=>{
 const READ='https://www.googleapis.com/auth/drive.readonly',WRITE=${cacheWrite};
 window.google={accounts:{oauth2:{
  initTokenClient:o=>({requestAccessToken:()=>setTimeout(()=>o.callback({access_token:'local-dev',expires_in:3600}))}),
  hasGrantedAllScopes:(r,scope)=>scope===READ||WRITE
 }}};
 const real=window.fetch.bind(window);
 window.fetch=(input,init)=>{const url=String(input instanceof Request?input.url:input);
  return real(url.startsWith('https://www.googleapis.com/')?'/dev-drive/'+url.slice(27):input,init);};
 document.addEventListener('DOMContentLoaded',()=>{
  document.body.insertAdjacentHTML('afterbegin','<p class="dev-banner" role="note">LOCAL DEV · sign-in bypassed · Drive via collector credentials'+(WRITE?' · shared cache WRITE on':' · read-only')+'</p>');
  const panel=document.getElementById('connect-panel'),id=document.getElementById('client-id');
  if(panel&&!panel.hidden){id.value='local-dev.apps.googleusercontent.com';id.dispatchEvent(new Event('input'));document.getElementById('connect').click();}
 });
})();`;

export function createDevServer({proxy,port,write=false}){
 const hosts=new Set([`127.0.0.1:${port}`,`localhost:${port}`]);
 return createServer(async(req,res)=>{
 try{
  // Only same-machine pages addressed to this server (blocks DNS-rebinding pages from using the proxy).
  if(!hosts.has(req.headers.host)){res.writeHead(421);return res.end('Wrong host');}
  const url=new URL(req.url,'http://'+req.headers.host),pathname=decodeURIComponent(url.pathname);
  if(pathname.startsWith('/dev-drive/'))return await proxy(req,res,url.pathname.slice(11)+url.search);
  let body,type;
  if(pathname==='/'||pathname==='/index.html'){
   body=(await readFile(root+'/index.html','utf8')).replace('<script src="https://accounts.google.com/gsi/client" async defer></script>','<script src="./dev/stub.js"></script>').replace('__BUILD_VERSION__','local dev');type=types['.html'];
  }else if(pathname==='/dev/stub.js'){body=stub;type=types['.js'];}
  else if(pathname==='/src/config.js'){body=`export const PRICE_PROXY_URL=${JSON.stringify(process.env.MV_PRICE_PROXY_URL??PRICE_PROXY_URL)};\nexport const oauthConfig=null;\n`;type=types['.js'];}
  else{
   const file=resolve(root,'.'+pathname);
   if(!file.startsWith(root+sep+'src'+sep))throw new Error('Not served');
   body=await readFile(file);type=types[extname(file)]||'application/octet-stream';
  }
  res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'});res.end(body);
 }catch(error){
  if(res.headersSent)return res.end();
  const login=/GOOGLE_LOGIN_REQUIRED|DESKTOP_CLIENT_REQUIRED/.test(error.message||'');
  res.writeHead(login?503:404,{'Content-Type':'text/plain'});res.end(login?'Google is not connected: connect it on View Back Admin first.':'Not found');
 }
 });
}
export async function startDevLocal(ctx,{write=false,port=Number(process.env.PORT||5174)}={}){
 const latency=Math.max(0,Number(process.env.MV_DEV_LATENCY||0));
 const server=createDevServer({port,write,proxy:ctx.dev.googleProxy({token:options=>ctx.google.accessToken(options),write,latency})});
 await new Promise((done,fail)=>{server.once('error',fail);server.listen(port,'127.0.0.1',done);});
 return {server,url:`http://127.0.0.1:${port}/`+(latency?` · +${latency} ms per Drive call`:'')+(write?' · shared cache WRITE enabled':' · read-only')};
}
