// The owner's notes on companies, kept in market-view-data/_market-view-comments.json. A note is on
// one company, or (general) for every company. Removed notes stay in the file with removedAt, so
// what a past judgement was told is never lost. The same file keeps the owner's plan for a company (buy more
// or exit): every change is added, and the newest one holds. (ARC-0007)
export const COMMENTS_FILE='_market-view-comments.json';
const MAX=1000;
const note=n=>n&&typeof n.id==='string'&&typeof n.text==='string'&&typeof n.at==='string';

export const PLANS=Object.freeze({buy:'Buy more',exit:'Exit'});
const plan=p=>p&&typeof p.slug==='string'&&typeof p.at==='string'&&(p.plan===''||Object.hasOwn(PLANS,p.plan));
export function validComments(doc){
 return doc?.version===1&&Array.isArray(doc.notes)?{notes:doc.notes.filter(note),plans:(Array.isArray(doc.plans)?doc.plans:[]).filter(plan)}:null;
}
// '' when there is no plan.
export const planFor=(plans,slug)=>(plans||[]).filter(p=>p.slug===slug).at(-1)?.plan||'';
// The notes that bear on one company, newest first: its own and the general ones.
export const notesFor=(notes,slug)=>(notes||[]).filter(n=>!n.removedAt&&(n.general||n.slug===slug)).sort((a,b)=>b.at.localeCompare(a.at));

const current=existing=>{
 if(existing&&!(existing.version===1&&Array.isArray(existing.notes)))throw new Error('COMMENTS_FILE_UNSUPPORTED');
 return existing?.notes||[];
};
const wrap=(existing,notes,at)=>({version:1,updatedAt:at,notes,plans:existing?.plans||[]});
export function addNote(existing,{slug,text,general=false},now=new Date(),id=crypto.randomUUID()){
 const clean=String(text||'').trim().slice(0,MAX),at=now.toISOString();
 if(!clean||(!general&&!slug))throw new Error('EMPTY_NOTE');
 return wrap(existing,[...current(existing),{id,at,text:clean,...(general?{general:true}:{}),slug}],at);
}
export function removeNote(existing,id,now=new Date()){
 const at=now.toISOString();
 return wrap(existing,current(existing).map(n=>n.id===id&&!n.removedAt?{...n,removedAt:at}:n),at);
}
export function setPlan(existing,{slug,plan:value},now=new Date()){
 const at=now.toISOString(),notes=current(existing);
 if(!plan({slug,plan:value,at}))throw new Error('INVALID_PLAN');
 return {...wrap(existing,notes,at),plans:[...(existing?.plans||[]),{slug,plan:value,at}]};
}

// Read, change and write the file in Drive, so a note added from another device is not overwritten.
// `drive` needs list(query) and request(url,options), as the dashboard cache has.
export const saveComments=(drive,folderId,change)=>saveDriveFile(drive,folderId,COMMENTS_FILE,change);
export async function saveDriveFile(drive,folderId,name,change){
 const files='https://www.googleapis.com/drive/v3/files',json={'Content-Type':'application/json'};
 let file=(await drive.list("trashed = false and '"+folderId+"' in parents and name = '"+name+"'"))[0];
 const existing=file?await drive.request(files+'/'+encodeURIComponent(file.id)+'?alt=media&supportsAllDrives=true'):null;
 const doc=change(existing);
 if(!file)file=await drive.request(files+'?fields=id&supportsAllDrives=true',{method:'POST',headers:json,body:JSON.stringify({name,parents:[folderId],mimeType:'application/json'})});
 await drive.request('https://www.googleapis.com/upload/drive/v3/files/'+encodeURIComponent(file.id)+'?uploadType=media&fields=id&supportsAllDrives=true',{method:'PATCH',headers:json,body:JSON.stringify(doc)});
 return doc;
}
