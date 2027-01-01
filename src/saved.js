// The copy this device keeps between visits, until Disconnect (ARC-0010).
import {PortfolioCache,fileRevision} from './cache.js';
const KEEP=90*86400000;   // rolls forward with every successful load
export const savedCache=(clientId,{now=Date.now(),...options}={})=>new PortfolioCache('device:'+clientId,now+KEEP,options);
const key=(rootId,name)=>'side:'+rootId+':'+name;
// The collector's files as last downloaded: name -> document (null when the folder had none).
export async function readSide(saved,rootId,names){
 const out=new Map();
 await Promise.all(names.map(async name=>{const kept=await saved?.get(key(rootId,name));if(kept)out.set(name,kept.doc);}));
 return out;
}
// One listing for all of them, then only the changed files are downloaded, side by side.
// onFile(name, doc) runs for each that differs from the saved copy, as soon as it arrives.
// A file that cannot be read keeps what is on screen.
export async function loadSide({drive,folderId,rootId,names,saved,onFile}){
 const files=await drive.list("trashed = false and '"+folderId+"' in parents and ("+names.map(n=>"name = '"+n+"'").join(' or ')+")");
 await Promise.all(names.map(async name=>{
  const file=files.filter(f=>f.name===name).sort((a,b)=>a.id.localeCompare(b.id))[0];
  const revision=file?fileRevision(file):'none',kept=await saved?.get(key(rootId,name));
  if(kept&&revision&&kept.revision===revision)return;
  try{
   const doc=file?await drive.request('https://www.googleapis.com/drive/v3/files/'+encodeURIComponent(file.id)+'?alt=media&supportsAllDrives=true'):null;
   await saved?.set(key(rootId,name),{revision,doc});onFile(name,doc);
  }catch(error){if(error.authExpired||error.name==='AbortError')throw error;}
 }));
}
