// Shared by the *-view apps; the master copy is view-back web/ (ARC-0002). Do not edit a copy.
// A new release reaches an open page by itself: version.json (written by the build) is compared with
// the commit stamped in the page, and the page reloads at a moment the app calls safe.
const EVERY=5*60*1000,RETRY=10*60*1000,KEY='view.update:';

export const runningVersion=(doc=globalThis.document)=>{
 const v=doc?.querySelector('meta[name="app-version"]')?.content||'';return v&&!v.startsWith('__')?v:'';
};

export class Updater{
 constructor({running,fetcher=globalThis.fetch.bind(globalThis),safe=()=>true,apply=()=>globalThis.location.reload(),storage=globalThis.sessionStorage,now=Date.now,url='./version.json'}){
  Object.assign(this,{running,fetcher,safe,apply,storage,now,url});this.next='';this.checked=0;this.busy=false;
 }
 // Reads the published version, at most once per `every` unless forced.
 async check({force=false,every=EVERY}={}){
  if(!this.running||this.busy||!force&&this.now()-this.checked<every)return this.run();
  this.busy=true;this.checked=this.now();
  try{
   const reply=await this.fetcher(this.url+'?t='+this.now(),{cache:'no-store'});
   const short=reply.ok?(await reply.json())?.short:'';
   this.next=typeof short==='string'&&short!==this.running?short:'';
  }catch{/* offline: the page in hand keeps working */}
  finally{this.busy=false;}
  return this.run();
 }
 // Reloads if a release is waiting and this is a safe moment. A reload that still shows the old page
 // (the host's cache lags) is not repeated for ten minutes, so it can never loop.
 run(){
  if(!this.next||!this.safe())return false;
  try{
   const [version,at]=(this.storage.getItem(KEY+this.url)||'').split(' ');
   if(version===this.next&&this.now()-Number(at)<RETRY)return false;
   this.storage.setItem(KEY+this.url,this.next+' '+this.now());
  }catch{return false;}   // without memory a loop could not be stopped
  this.apply();return true;
 }
}

// Wires the updater to the page. Returns null in local development (nothing stamped).
export function watchForUpdates({safe,apply,win=globalThis.window,doc=globalThis.document}={}){
 const running=runningVersion(doc);if(!running)return null;
 const updater=new Updater({running,safe,apply});
 const look=()=>updater.check({every:30000});
 win.addEventListener('focus',look);win.addEventListener('online',look);
 doc.addEventListener('visibilitychange',look);
 // Every half minute: asks the network at most every five, and retries a release that had to wait.
 win.setInterval(()=>{if(doc.visibilityState==='visible')updater.check();else updater.run();},30000);
 updater.check({force:true});
 return updater;
}
