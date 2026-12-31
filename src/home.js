// The front page's figures (VB-026). Pure: positions and each one's day move come in.
const num=v=>typeof v==='number'&&Number.isFinite(v);
export const shortMoney=v=>{if(!num(v))return '—';const a=Math.abs(v),s=v<0?'−':'';return s+'₹'+(a>=1e7?(a/1e7).toFixed(2)+'Cr':a>=1e5?(a/1e5).toFixed(2)+'L':a>=1e3?(a/1e3).toFixed(1)+'k':Math.round(a));};
// Equity is what remains after cash and gold. No split is shown when a part is unknown.
export function split({value,cashEquivalent,goldValue}){
 if(!num(value)||value<=0||!num(cashEquivalent)||!num(goldValue))return [];
 return [['equity','Equity',Math.max(0,value-cashEquivalent-goldValue)],['gold','Gold',goldValue],['cash','Cash',cashEquivalent]]
  .filter(([,,v])=>v>0).map(([id,label,v])=>({id,label,value:v,share:v/value}));
}
// Dash lengths and offsets that draw the split as one ring of circumference `length`.
export function ringArcs(parts,length,gap=3){
 let from=0;return parts.map(p=>{const arc={id:p.id,dash:Math.max(1,p.share*length-(parts.length>1?gap:0)),offset:0-from*length};from+=p.share;return arc;});
}
// The whole portfolio's move today, in percent. Null unless most of its value has a day move.
export function todayMove(positions,dayOf){
 let total=0,covered=0,amount=0;
 for(const r of positions){if(!num(r.value))continue;total+=r.value;const d=dayOf(r);if(d&&num(d.amount)){covered+=r.value;amount+=d.amount;}}
 return total>0&&covered/total>=0.9&&covered-amount>0?amount/(covered-amount)*100:null;
}
