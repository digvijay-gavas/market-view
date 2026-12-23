// Public client ID and per-folder display selections only. Credentials never use localStorage.
const valid=id=>typeof id==='string'&&/^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(id);
const key='marketView.oauthClientId';
export function restoreClientId(storage){try{const id=(storage??globalThis.localStorage).getItem(key);return valid(id)?id:'';}catch{return '';}}
export function saveClientId(id,storage){try{const target=storage??globalThis.localStorage;if(!id)target.removeItem(key);else if(valid(id))target.setItem(key,id);}catch{/* Browser storage may be disabled. The current session still works. */}}

const selectionKey=(client,root)=>'marketView.accounts:'+client+':'+root;
export function normalizeSelection(value){return value===null?null:Array.isArray(value)&&value.every(x=>typeof x==='string'&&/^[a-z0-9_-]+$/.test(x))?[...new Set(value)].sort():null;}
export function restoreSelection(client,root,storage){try{return normalizeSelection(JSON.parse((storage??globalThis.localStorage).getItem(selectionKey(client,root))||'null'));}catch{return null;}}
export function saveSelection(client,root,value,storage){try{(storage??globalThis.localStorage).setItem(selectionKey(client,root),JSON.stringify(normalizeSelection(value)));return true;}catch{return false;}}

// Core holdings for the Core/Satellite split: the holding keys the user ticked, per client and folder.
// null = never chosen. Kept in this browser only; the viewer never writes to the store.
const coreKey=(client,root)=>'marketView.core:'+client+':'+root;
export function normalizeCore(value){return Array.isArray(value)&&value.every(x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x))?[...new Set(value)].sort():null;}
export function restoreCore(client,root,storage){try{return normalizeCore(JSON.parse((storage??globalThis.localStorage).getItem(coreKey(client,root))||'null'));}catch{return null;}}
export function saveCore(client,root,value,storage){try{(storage??globalThis.localStorage).setItem(coreKey(client,root),JSON.stringify(normalizeCore(value)));return true;}catch{return false;}}

// Overview chart: the comparison lines unticked and the real estate place chosen, in this browser.
const chartKey='marketView.chart';
export function normalizeChart(value){
 const hidden=Array.isArray(value?.hidden)?[...new Set(value.hidden.filter(x=>typeof x==='string'&&/^[a-z0-9]{1,20}$/.test(x)))]:[];
 const place=typeof value?.place==='string'&&value.place&&value.place.length<=60?value.place:'All India';
 return {hidden,place,currency:value?.currency==='usd'?'usd':'inr'};
}
export function restoreChart(storage){try{return normalizeChart(JSON.parse((storage??globalThis.localStorage).getItem(chartKey)));}catch{return normalizeChart(null);}}
export function saveChart(value,storage){try{(storage??globalThis.localStorage).setItem(chartKey,JSON.stringify(normalizeChart(value)));return true;}catch{return false;}}
