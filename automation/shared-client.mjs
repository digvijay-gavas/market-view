// The *-view apps share one published Google Desktop OAuth client for their PC tools, so their
// offline logins do not expire weekly. It is saved once per Windows user, sealed with DPAPI, and
// read by every app's admin page (Health View uses the same file, purpose and format).
import {readFile,writeFile,rename,rm,mkdir} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {join,dirname} from 'node:path';
import {randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const PURPOSE='View Apps desktop client v1';
export const sharedClientFile=(base=process.env.VIEW_APPS_HOME)=>join(base??join(process.env.LOCALAPPDATA||join(process.env.USERPROFILE||'.','AppData','Local'),'ViewApps'),'google-desktop-client.dpapi');
export function desktopClient(doc){const c=doc?.installed;if(typeof c?.client_id!=='string'||!/^\d+-[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/.test(c.client_id)||typeof c.client_secret!=='string')throw new Error('DESKTOP_CLIENT_REQUIRED');return {installed:{client_id:c.client_id,client_secret:c.client_secret}};}
function dpapi(operation,value){
 if(process.platform!=='win32')throw new Error('The shared PC Google client requires Windows.');
 return new Promise((resolve,reject)=>{
  const child=spawn('powershell.exe',['-NoProfile','-NonInteractive','-File',fileURLToPath(new URL('dpapi.ps1',import.meta.url)),operation,'-Purpose',PURPOSE],{windowsHide:true,stdio:['pipe','pipe','ignore']});let out='';
  child.stdout.setEncoding('utf8');child.stdout.on('data',b=>{out+=b;});const fail=()=>reject(new Error('Windows could not open or save the shared Google client.'));
  child.on('error',fail);child.stdin.on('error',fail);child.on('close',code=>code===0?resolve(out):fail());child.stdin.end(value);
 });
}
export async function readSharedClient(path=sharedClientFile()){const sealed=await readFile(path,'utf8').catch(error=>{if(error.code==='ENOENT')return null;throw error;});return sealed&&desktopClient(JSON.parse(await dpapi('unprotect',sealed)));}
export async function saveSharedClient(client,path=sharedClientFile()){
 await mkdir(dirname(path),{recursive:true,mode:0o700});const tmp=path+'.'+randomBytes(8).toString('hex')+'.tmp';
 try{await writeFile(tmp,await dpapi('protect',JSON.stringify(desktopClient(client))),{flag:'wx',mode:0o600});await rename(tmp,path);}finally{await rm(tmp,{force:true});}
}
