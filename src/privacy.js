// Keeping the figures private (VB-034). Amounts and quantities are covered on screen until the eye
// is tapped, and an unlocked app locks as soon as it is left.
const HIDDEN='••••';
// Rupee figures, and counts of shares. A company's own "₹ crore" figures are public and stay.
const AMOUNT=/₹(?![\d,.\s]*crore)\s?[+−-]?\d[\d,]*(?:\.\d+)?(?:\s?(?:Cr|k|L)\b)?/g;
const COUNT=/\d[\d,]*(?:\.\d+)?(?=\s?(?:qty\b|shares?\b|×\s?₹))/g;
export const maskText=text=>text.replace(AMOUNT,'₹'+HIDDEN).replace(COUNT,HIDDEN);

// Covers every figure under `root`, including what is drawn later; show() puts the text back.
export function amountCover(root,{Observer=globalThis.MutationObserver}={}){
 const kept=new Map();let hidden=false;
 const put=(node,key,read,write)=>{
  const now=read(),entry=kept.get(node)?.[key];if(now===null||entry&&now===entry.masked)return;
  const masked=key==='text'&&node.parentElement?.classList.contains('private')&&/\d/.test(now)?HIDDEN:maskText(now);
  if(masked===now)return;
  if(!kept.has(node))kept.set(node,{});kept.get(node)[key]={original:now,masked};write(masked);
 };
 const cover=node=>{
  if(node.nodeType===3)return put(node,'text',()=>node.nodeValue,v=>node.nodeValue=v);
  if(node.nodeType!==1)return;
  for(const name of ['title','aria-label'])put(node,name,()=>node.getAttribute(name),v=>node.setAttribute(name,v));
  for(const child of node.childNodes)cover(child);
 };
 const observer=new Observer(changes=>{
  for(const c of changes)if(c.type==='childList')for(const n of c.addedNodes)cover(n);else cover(c.target);
  for(const node of kept.keys())if(!node.isConnected)kept.delete(node);
 });
 return {
  get hidden(){return hidden;},
  hide(){if(hidden)return;hidden=true;cover(root);observer.observe(root,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['title','aria-label']});},
  show(){
   if(!hidden)return;hidden=false;observer.disconnect();
   for(const [node,entries] of kept)for(const [key,{original,masked}] of Object.entries(entries)){
    if(key==='text'){if(node.nodeValue===masked)node.nodeValue=original;}else if(node.getAttribute(key)===masked)node.setAttribute(key,original);
   }
   kept.clear();
  }
 };
}

// Lock on leaving. A sign-in or passkey sheet opened by the app itself also hides the page, so that
// one absence is let through, for a short time only.
export const SIGN_IN_MS=2*60000;
export class LeaveLock{
 constructor({unlocked,lock,restart,cover=()=>{},now=Date.now}){Object.assign(this,{unlocked,lock,restart,cover,now});this.busy=0;this.away=null;this.locked=false;}
 // Losing focus usually comes before the page is hidden, while the phone can still draw a blank
 // screen in place of the figures. It only covers; coming back to it uncovers.
 blur(){if(!this.locked&&!this.busy&&this.unlocked())this.cover(true);}
 focus(){if(!this.locked)this.cover(false);}
 begin(){this.busy++;}
 end(){this.busy=Math.max(0,this.busy-1);}
 leave(){
  if(this.locked||!this.unlocked())return;
  if(this.busy){this.away??=this.now();return;}
  this.locked=true;this.lock();
 }
 back(){
  const away=this.away;this.away=null;
  if(!this.locked&&away!==null&&this.now()-away>SIGN_IN_MS){this.locked=true;this.lock();}
  if(this.locked)this.restart();else this.cover(false);
 }
}
