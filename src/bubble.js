// The floating bubble (VB-027): what each screen can do from it, and its gestures. One action sits on
// the bubble itself; more fan out, picked by a tap or by dragging from the bubble and letting go.
export function bubbleActions(view,{canLock,ready,core=false}){
 const actions=[];
 if(view==='holdings'&&ready)actions.push('search');
 if(view==='allocation'&&ready&&core)actions.push('core');
 if(ready)actions.push('amounts');
 if(canLock)actions.push('lock');
 return actions;
}
export function setupBubble(root,onAction,doc=document){
 const main=root.querySelector('.bubble-main'),items=[...root.querySelectorAll('[data-act]')];
 let actions=[],wasOpen=false;
 const open=on=>{root.classList.toggle('open',on);main.setAttribute('aria-expanded',String(on));};
 const act=id=>{open(false);onAction(id);};
 const under=event=>doc.elementFromPoint(event.clientX,event.clientY)?.closest('[data-act]');
 const hot=item=>{for(const b of items)b.classList.toggle('hot',b===item);};
 main.addEventListener('pointerdown',event=>{
  if(actions.length<2||event.button)return;
  event.preventDefault();main.setPointerCapture(event.pointerId);wasOpen=root.classList.contains('open');open(true);
 });
 main.addEventListener('pointermove',event=>{if(main.hasPointerCapture(event.pointerId))hot(under(event));});
 main.addEventListener('pointerup',event=>{
  if(actions.length<2||event.button)return;
  const item=under(event);hot(null);
  if(item&&root.contains(item))act(item.dataset.act);else if(wasOpen)open(false);
 });
 main.addEventListener('pointercancel',()=>{hot(null);open(false);});
 // A click without a pointer (detail 0) is the keyboard; with one action every click runs it.
 main.addEventListener('click',event=>{if(actions.length===1)act(actions[0]);else if(!event.detail)open(!root.classList.contains('open'));});
 for(const b of items)b.addEventListener('click',()=>act(b.dataset.act));
 root.querySelector('.bubble-scrim').addEventListener('click',()=>open(false));
 doc.addEventListener('keydown',event=>{if(event.key==='Escape')open(false);});
 return {set(next){
  actions=next;root.hidden=!next.length;open(false);
  root.dataset.single=next.length===1?next[0]:'';root.dataset.count=next.length;
  for(const b of items)b.hidden=next.length<2||!next.includes(b.dataset.act);
  main.setAttribute('aria-label',next.length===1?{lock:'Lock',search:'Search',core:'Edit Core',amounts:'Show or hide amounts'}[next[0]]:'Actions');
  if(next.length>1)main.setAttribute('aria-haspopup','menu');else main.removeAttribute('aria-haspopup');
 }};
}
