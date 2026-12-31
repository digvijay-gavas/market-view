// The screen side of the analysis: the ring icon, the ring's own card with past quarters, and the
// named map. The ring's parts keep fixed places, growth centred at the top; the four boxes in the
// middle show where the stock sits on the map. Judging is in analysis.js.
import {PARTS,VERDICTS,strength,place,quarterLabel,daysAgo} from './analysis.js';
import {SIGNAL_WORDS,aiWords,minutesAgo} from './signals.js';
const NS='http://www.w3.org/2000/svg';
const svg=(name,attrs={},value)=>{const e=document.createElementNS(NS,name);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);if(value!==undefined)e.textContent=value;return e;};
const el=(tag,value='',cls='')=>{const e=document.createElement(tag);if(value!=='')e.textContent=value;if(cls)e.className=cls;return e;};
const num=x=>typeof x==='number'&&Number.isFinite(x);
const gapText=v=>num(v)?(v>0?'+':'')+v.toFixed(1)+'%':'n/a';
const describe=parts=>PARTS.map(p=>p.name+' '+VERDICTS[parts[p.id].verdict]).join(', ');

const point=(a,r)=>(17+r*Math.sin(a)).toFixed(1)+' '+(17-r*Math.cos(a)).toFixed(1);
const step=2*Math.PI/PARTS.length;
// The owner's plan sits in the ring's top-right gap: a dot while waiting, an arrow (up buy, down exit)
// once the time has come, a hollow arrow while the rules see a signal Claude has not confirmed.
// mark: {plan:'buy'|'exit', ready, waiting} or null.
const MARK={x:17+15*Math.sin(step/2),y:17-15*Math.cos(step/2),space:3.2};
const PLAN_WORDS={buy:'you plan to buy more',exit:'you plan to exit'};
let masks=0;
function markShape({plan,ready,waiting},attrs){
 const {x,y}=MARK;
 return ready||waiting?svg('path',{d:'M0-6L5.5 0H2V6H-2V0H-5.5Z',transform:`translate(${x} ${y}) scale(.95)${plan==='exit'?' rotate(180)':''}`,...attrs}):svg('circle',{cx:x,cy:y,r:3.8,...attrs});
}
// The ring is drawn once and then only re-classed, so a change in a part can be seen as movement.
export function ringIcon(parts,gap,size=34,mark=null){
 const icon=svg('svg',{viewBox:'0 0 34 34',width:size,height:size,class:'ring-svg',role:'img'});
 const arcs=svg('g',{class:'ring-arcs'}),boxes=svg('g',{class:'ring-boxes'});
 PARTS.forEach((p,i)=>arcs.append(svg('path',{d:'M'+point((i-.5)*step+.17,14)+'A14 14 0 0 1 '+point((i+.5)*step-.17,14)})));
 for(const x of [0,1])for(const y of [0,1])boxes.append(svg('rect',{x:10.5+x*7,y:10.5+y*7,width:6,height:6,rx:1.5}));
 icon.append(arcs,boxes,svg('g',{class:'ring-mark'}));
 paintRing(icon,parts,gap,mark);return icon;
}
export function paintRing(icon,parts,gap,mark=null){
 icon.querySelectorAll('.ring-arcs path').forEach((path,i)=>path.setAttribute('class','ring-'+parts[PARTS[i].id].verdict));
 const at=place(parts,gap);
 icon.querySelectorAll('.ring-boxes rect').forEach((box,i)=>box.setAttribute('class',at&&Math.floor(i/2)===(at.right?1:0)&&i%2===(at.top?0:1)?'ring-here':'ring-box'));
 icon.setAttribute('aria-label',describe(parts)+(mark?', '+PLAN_WORDS[mark.plan]+(mark.ready?', signal confirmed':mark.waiting?', signal not confirmed':''):''));
 // An even space around the mark is cut out of the parts.
 const arcs=icon.querySelector('.ring-arcs'),holder=icon.querySelector('.ring-mark');
 arcs.removeAttribute('mask');holder.replaceChildren();
 if(!mark)return;
 const id='ring-cut-'+(++masks),area={x:-5,y:-5,width:44,height:44},cut=svg('mask',{id,maskUnits:'userSpaceOnUse',...area});
 cut.append(svg('rect',{...area,fill:'#fff'}),markShape(mark,{fill:'#000',stroke:'#000','stroke-width':MARK.space*2,'stroke-linejoin':'round'}));
 holder.append(cut,markShape(mark,{class:'mark-'+mark.plan+(!mark.ready&&mark.waiting?' mark-hollow':'')}));arcs.setAttribute('mask','url(#'+id+')');
}
export function ringButton(entry,gap,name,open,mark=null){
 const b=el('button','','ring-button');b.type='button';b.title=name+': what the ring says';
 if(entry.flag)b.append(el('span',entry.flag,'ring-flag'));
 b.append(ringIcon(entry.parts,gap,34,mark));
 b.addEventListener('click',e=>{e.stopPropagation();open(b);});b.addEventListener('keydown',e=>e.stopPropagation());
 return b;
}

// The card: the ring large and labelled, then over past quarters, then each part's reason.
// `entries` oldest first; `gap` is today's price against its 200-day average. Returns a stop function.
export function fillRingCard({head,body},{name,entries,gap,notes,signals}){
 head.replaceChildren(el('h3',name),el('p','How the business is doing','fine'));
 const steps=entries.map((e,i)=>({entry:e,label:quarterLabel(e.period)+' quarter',short:quarterLabel(e.period),gap:i===entries.length-1?gap:e.priceGap??null}));
 let at=steps.length-1,timer=null;const opened=new Set();
 const stop=()=>{clearInterval(timer);timer=null;};
 const big=svg('svg',{viewBox:'0 0 300 164',class:'ring-big'});
 PARTS.forEach((p,i)=>{const a=i*step,x=150+Math.sin(a)*68;big.append(svg('text',{x:x.toFixed(0),y:(86-Math.cos(a)*66).toFixed(0),class:'ring-name','data-part':p.id,'text-anchor':Math.abs(Math.sin(a))<.1?'middle':Math.sin(a)>0?'start':'end'},p.name));});
 // Today's plan is shown on the latest quarter only.
 // The arrow needs a signal that Claude agreed with.
 const markAt=i=>{const plan=i===steps.length-1&&notes?.plan();return plan?{plan,ready:signals?.ready(plan)===true,waiting:signals?.waiting(plan)===true}:null;};
 const ring=ringIcon(steps[at].entry.parts,steps[at].gap,102,markAt(at));ring.setAttribute('x',99);ring.setAttribute('y',31);big.append(ring);
 const when=el('p','','ring-when'),price=el('p','','fine ring-price'),parts=el('div','','ring-parts'),strip=el('div','','ring-strip');
 const play=el('button','','quiet'),slider=el('input');play.type='button';slider.type='range';slider.min=0;slider.max=steps.length-1;slider.setAttribute('aria-label','Quarter');
 const controls=el('div','','ring-controls');controls.append(play,slider);
 const picks=steps.map((s,i)=>{const b=el('button','','ring-step');b.type='button';b.append(ringIcon(s.entry.parts,s.gap),el('span',s.short));b.addEventListener('click',()=>{stop();at=i;paint();});strip.append(b);return b;});
 function paint(){
  const now=steps[at],before=steps[at-1];
  paintRing(ring,now.entry.parts,now.gap,markAt(at));when.textContent=now.label+(now.entry.filledIn?' · filled in later':now.entry.judgedAt?' · analysed '+daysAgo(now.entry.judgedAt):'');
  price.textContent=num(now.gap)?'Price '+gapText(now.gap)+' against its 200-day average':'No 200-day average for the price';
  slider.value=at;play.textContent=timer?'❚❚ Pause':'▶ Play';play.hidden=steps.length<2;controls.hidden=strip.hidden=steps.length<2;
  picks.forEach((b,i)=>b.setAttribute('aria-pressed',String(i===at)));
  parts.replaceChildren(...PARTS.map(p=>{
   const v=now.entry.parts[p.id],was=before?.entry.parts[p.id].verdict;
   // Verdict and reason show at once; opening the part shows how it was judged.
   const row=el('details','','ring-part'),summary=el('summary'),title=el('p');row.dataset.part=p.id;row.open=opened.has(p.id);
   title.append(el('strong',p.name),el('span',' '+VERDICTS[v.verdict],'ring-word ring-'+v.verdict));
   if(was&&was!==v.verdict)title.append(el('span','was '+VERDICTS[was],'ring-flag'));
   summary.append(title,el('p',v.why));
   row.append(summary,el('p',p.asks,'fine'));
   if(v.suggested)row.append(el('p','The rule alone says '+VERDICTS[v.suggested]+'; the judgement differs for the reason above.','fine'));
   if(v.facts?.length){const list=el('dl','','ring-facts');for(const [label,value] of v.facts)list.append(el('dt',label),el('dd',value));row.append(list);}
   if(v.rule)row.append(el('p','Rule: '+v.rule,'fine'));
   row.addEventListener('toggle',()=>row.open?opened.add(p.id):opened.delete(p.id));
   return row;}));
  if(now.entry.sources?.length)parts.append(el('p','From: '+now.entry.sources.join('; '),'fine'));
 }
 play.addEventListener('click',()=>{
  if(timer){stop();return paint();}
  at=0;timer=setInterval(()=>{if(at>=steps.length-1)stop();else at++;paint();},1100);paint();
 });
 for(const label of big.querySelectorAll('.ring-name'))label.addEventListener('click',()=>{const row=parts.querySelector('[data-part="'+label.dataset.part+'"]');row.open=true;row.scrollIntoView({behavior:'smooth',block:'nearest'});});
 slider.addEventListener('input',()=>{stop();at=Number(slider.value);paint();});
 body.replaceChildren(big,when,price,...(signals?[signalBox(signals,()=>notes?.plan(),paint)]:[]),...(notes?[planBox(notes,paint)]:[]),controls,strip,parts,el('p','Green good, thin amber middling, broken red weak, grey not judged. Right box: stronger business; top box: price above its 200-day average. This describes the business; it does not say buy or sell.','fine'));
 if(notes)body.append(noteBox(notes));
 paint();return stop;
}

// What the PC's last check says for a planned holding. signals: {state():{checkedAt,stock}, ready(plan), reload()}
function signalBox(signals,plan,changed){
 const box=el('div','','ring-signal');
 function paint(){
  const {checkedAt,stock}=signals.state(),wanted=plan();box.hidden=!wanted;if(!wanted)return;
  const mine=stock?.plan===wanted?stock:null,s=mine?.signal,lines=[];
  if(s){
   lines.push(el('p',SIGNAL_WORDS[s.kind],'ring-signal-title'),el('p',s.why));
   if(s.moment)lines.push(el('p',s.moment+'.'));
   lines.push(el('p',aiWords(s.ai)+(s.ai?' ('+minutesAgo(s.ai.at)+'): '+s.ai.why:''),s.ai?.agree?'':'ring-flag'));
  }else lines.push(el('p',mine?.error?'Its price could not be read at the last check.':mine?'No signal yet.':'Not checked yet: the PC picks a new plan up at its next check.'));
  const again=el('button','Refresh','quiet');again.type='button';
  again.addEventListener('click',async()=>{again.disabled=true;await signals.reload();changed();paint();});
  const foot=el('p',checkedAt?'Checked '+minutesAgo(checkedAt):'The PC has not checked yet','fine ring-checked');foot.append(again);
  box.replaceChildren(...lines,foot);
 }
 paint();signals.repaint=()=>{paint();};return box;
}

// Buy more, exit or no plan. plan() is '' when there is none.
function planBox(notes,changed){
 const box=el('div','','ring-plan'),row=el('div','','ring-plan-row'),status=el('p','','fine');status.setAttribute('aria-live','polite');
 const choices=[['','No plan'],['buy','Buy more'],['exit','Exit']].map(([value,label])=>{
  const b=el('button',label);b.type='button';b.dataset.plan=value;
  b.addEventListener('click',async()=>{
   choices.forEach(c=>c.disabled=true);status.textContent='Saving…';
   try{await notes.setPlan(value);status.textContent='';paint();changed();}
   catch{status.textContent='Not saved: Drive did not accept the change.';paint();}
  });return b;});
 function paint(){
  const plan=notes.plan();
  choices.forEach(b=>{b.disabled=!notes.canWrite;b.setAttribute('aria-pressed',String(b.dataset.plan===plan));});
  if(!status.textContent||status.textContent==='Saving…')status.textContent=plan?'A dot marks a plan, a hollow arrow an unconfirmed signal, a solid arrow a confirmed one.':'';
 }
 row.append(el('span','Your plan','fine'),...choices);box.append(row,status);paint();return box;
}

// The owner's notes on a company, or for every company; the judge reads them next time (ARC-0007).
// notes: {list():[{id,at,text,general}], canWrite, add(text,general), remove(id)}
function noteBox(notes){
 const box=el('div','','ring-notes'),list=el('div'),status=el('p','','fine');status.setAttribute('aria-live','polite');
 const paint=()=>{
  const items=notes.list();
  list.replaceChildren(...items.map(n=>{
   const row=el('div','','ring-note');row.append(el('p',n.text),el('span',n.at.slice(0,10)+(n.general?' · every company':''),'fine'));
   if(notes.canWrite){const x=el('button','Remove','quiet');x.type='button';x.addEventListener('click',()=>save(x,()=>notes.remove(n.id)));row.append(x);}
   return row;}));
  if(!items.length)list.append(el('p','No notes yet.','fine'));
 };
 async function save(button,work){
  button.disabled=true;status.textContent='Saving…';
  try{await work();status.textContent='Saved to Drive.';paint();return true;}
  catch{status.textContent='Not saved: Drive did not accept the change.';return false;}
  finally{button.disabled=false;}
 }
 box.append(el('h4','Your notes'),list);
 if(!notes.canWrite)box.append(el('p','This view cannot write to Drive, so notes cannot be added here.','fine'));
 else{
  const text=el('textarea'),all=el('input'),label=el('label','','ring-all'),add=el('button','Save note');
  text.rows=3;text.maxLength=1000;text.placeholder='What should be remembered when this is judged again?';text.setAttribute('aria-label','New note');
  all.type='checkbox';label.append(all,' Applies to every company');add.type='button';
  add.addEventListener('click',async()=>{if(!text.value.trim())return;if(await save(add,()=>notes.add(text.value,all.checked))){text.value='';all.checked=false;}});
  box.append(text,label,add,status);
 }
 paint();return box;
}

// One row per stock, ordered by price against the 200-day average and placed left to right by
// business strength, so every name shows without tapping. Rows are spaced by order, not to scale.
export function drawMap(box,rows,open){
 const list=rows.filter(r=>place(r.entry.parts,r.gap)).sort((a,b)=>b.gap-a.gap),left=rows.filter(r=>!place(r.entry.parts,r.gap));
 box.replaceChildren();
 if(!list.length){box.append(el('p','No holding can be placed yet: it needs a business analysis and 200 days of prices.','fine'));return;}
 const row=30,top=24,up=list.filter(r=>r.gap>=0).length,line=top+up*row+10,height=top+list.length*row+32;
 const x=s=>22+s*276,chart=svg('svg',{viewBox:`0 0 320 ${height}`,class:'map-svg'});
 chart.append(svg('path',{d:`M160 ${top}V${height-4}`,class:'map-mid'}),svg('path',{d:`M4 ${line}H316`,class:'map-average'}),
  svg('text',{x:4,y:14},'Weak business'),svg('text',{x:316,y:14,'text-anchor':'end'},'Strong business'),
  svg('text',{x:4,y:line-4},'▲ above 200-day average'),svg('text',{x:4,y:line+12},'▼ below'));
 list.forEach((r,i)=>{
  const cx=x(strength(r.entry.parts)),cy=top+i*row+15+(i>=up?20:0),before=cx>150,tx=before?cx-13:cx+13,anchor=before?'end':'start';
  const g=svg('g',{class:'map-row',tabindex:0,role:'button','aria-label':`${r.name}: price ${gapText(r.gap)} against its 200-day average. ${describe(r.entry.parts)}`});
  const icon=ringIcon(r.entry.parts,r.gap,22,r.mark);icon.setAttribute('x',cx-11);icon.setAttribute('y',cy-11);
  g.append(svg('rect',{x:0,y:cy-14,width:320,height:28,class:'map-hit'}),icon,svg('text',{x:tx,y:cy,'text-anchor':anchor,class:'map-name'},r.name),
   svg('text',{x:tx,y:cy+11,'text-anchor':anchor,class:r.gap<0?'map-gap map-loss':'map-gap map-gain'},gapText(r.gap)));
  g.addEventListener('click',()=>open(r,g));g.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();open(r,g);}});
  chart.append(g);
 });
 box.append(chart);
 if(left.length)box.append(el('p','Not on the map (too little history): '+left.map(r=>r.name).join(', ')+'.','fine'));
}
