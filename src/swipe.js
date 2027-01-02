// Sliding between two side-by-side cards with a finger (VB-035). On a graph, a swipe still moves the
// card; pressing and holding first lets the finger read the graph instead.
export const HOLD_MS=300,SLOP=10;
// What a finger that has moved this far is doing: nothing yet, sliding sideways, or scrolling.
export const intent=(dx,dy)=>Math.abs(dx)<SLOP&&Math.abs(dy)<SLOP?null:Math.abs(dx)>1.5*Math.abs(dy)?'slide':'scroll';
// Whether letting go moves on: far enough, or a quick flick.
export const passes=(dx,ms,width)=>Math.abs(dx)>width*.3||Math.abs(dx)>30&&Math.abs(dx)/Math.max(ms,1)>.4;

const CHARTS='svg.detail-svg,svg.hold-svg';
const ownsSideways=(node,root)=>{
 if(node.closest('input,textarea,select'))return true;
 for(let n=node;n&&n!==root;n=n.parentElement)if(n.scrollWidth>n.clientWidth+1&&/auto|scroll/.test(getComputedStyle(n).overflowX))return true;
 return false;
};
// side is +1 when the other card lies to the right (swipe left to reach it), -1 when to the left.
// begin() returns a slide {move(dx),end(commit)}, or null when there is nothing to slide to.
export function swipeCards(card,{side,begin}){
 let g=null;
 const drop=()=>{if(!g)return;clearTimeout(g.timer);g.chart?.classList.remove('scrubbing');g.slide?.end(false);g=null;};
 card.addEventListener('touchstart',e=>{
  drop();if(e.touches.length!==1||ownsSideways(e.target,card))return;
  const {clientX:x,clientY:y}=e.touches[0],chart=e.target.closest(CHARTS);
  g={x,y,at:Date.now(),chart,timer:chart&&setTimeout(()=>{if(g&&!g.slide){g.reading=true;chart.classList.add('scrubbing');}},HOLD_MS),slide:null,reading:false,dx:0};
 },{passive:true});
 card.addEventListener('touchmove',e=>{
  if(!g)return;
  if(e.touches.length!==1)return drop();
  if(g.reading){e.preventDefault();return;}
  const dx=e.touches[0].clientX-g.x,dy=e.touches[0].clientY-g.y;
  if(!g.slide){
   const what=intent(dx,dy);if(!what)return;
   clearTimeout(g.timer);
   if(what==='scroll'||dx*side>0||!(g.slide=begin()))return drop();
  }
  e.preventDefault();g.dx=side>0?Math.min(0,dx):Math.max(0,dx);g.slide.move(g.dx);
 },{passive:false});
 card.addEventListener('touchend',()=>{
  if(!g)return;
  const slide=g.slide;g.slide=null;slide?.end(passes(g.dx,Date.now()-g.at,card.offsetWidth));drop();
 });
 card.addEventListener('touchcancel',drop);
}
