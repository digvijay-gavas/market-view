// Satellite groups: the family's own grouping of its holdings (ARC-0005). The source file is
// market-data/portfolio_subgroups.json, {"Group name": ["SYMBOL", …], …}; the collector copies it to
// market-view-data as _market-view-groups.json. When there are groups, they replace Core/Satellite.
export const GROUPS_SOURCE='portfolio_subgroups.json';
export const GROUPS_FILE='_market-view-groups.json';
// An exchange cannot list on itself, so National Stock Exchange of India trades only on BSE, under a
// numeric code. People write it as NSE.
const ALIASES={NSE:{symbol:'544937',key:'national-stock-exchange-of-india-ltd'}};

const symbols=list=>[...new Set(list.filter(s=>typeof s==='string'&&s.trim()).map(s=>s.trim().toUpperCase()))];
// The source file as written by a person: null when it is not a set of named symbol lists.
export function parseGroups(raw){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
 const entries=Object.entries(raw);
 if(entries.length>20||!entries.every(([name,list])=>name.trim()&&name.length<=80&&Array.isArray(list)&&list.length<=500&&list.every(s=>typeof s==='string'&&s.length<=80)))return null;
 const groups=entries.map(([name,list])=>({name:name.trim(),symbols:symbols(list)})).filter(g=>g.symbols.length);
 return new Set(groups.map(g=>g.name)).size===groups.length?groups:null;
}
// The collector's copy, as the site reads it: null when there are no groups.
export function validGroups(doc){
 if(doc?.version!==1||!Array.isArray(doc.groups))return null;
 const groups=doc.groups.filter(g=>g&&typeof g.name==='string'&&g.name&&Array.isArray(g.symbols)).map(g=>({name:g.name,symbols:symbols(g.symbols)})).filter(g=>g.symbols.length);
 return groups.length?{groups,savedAt:typeof doc.savedAt==='string'?doc.savedAt:null}:null;
}
// Each group's holdings, matched by exchange symbol only. A holding named twice stays in the first
// group. `unmatched`: symbols nobody here holds.
export function matchGroups(positions,groups){
 const used=new Set();
 return groups.map((g,i)=>{
  const keys=[],unmatched=[];
  for(const symbol of g.symbols){
   const alias=ALIASES[symbol];
   const hit=positions.filter(p=>p.symbol?.toUpperCase()===symbol||alias&&(p.symbol===alias.symbol||p.key===alias.key));
   if(!hit.length){unmatched.push(symbol);continue;}
   for(const p of hit)if(!used.has(p.key)){used.add(p.key);keys.push(p.key);}
  }
  return {id:'group-'+i,name:g.name,keys,unmatched};
 });
}
// A planet holds two short lines of its group's name.
export function planetName(name,width=11){
 const words=String(name).split(/\s+/),lines=[''];
 for(const word of words){const last=lines.at(-1);if(!last)lines[lines.length-1]=word;else if((last+' '+word).length<=width)lines[lines.length-1]=last+' '+word;else lines.push(word);}
 const cut=s=>s.length>width?s.slice(0,width-1)+'…':s;
 return lines.length>2?[cut(lines[0]),cut(lines.slice(1).join(' '))]:lines.map(cut);
}
