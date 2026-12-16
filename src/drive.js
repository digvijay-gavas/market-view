import {materializePositions} from './progressive.js';
import {isBmPartition} from './bm.js';
import {fileRevision} from './cache.js';
import {SNAPSHOT, newestValid, validateSnapshot, confirmationAt} from './model.js';
import {MV_FOLDER,MV_DATASETS,MV_SOURCES,lotsAsReport,weightsAsSmallcase,dividendsAsReport} from './mv-data.js';
const API='https://www.googleapis.com/drive/v3';
const FOLDER='application/vnd.google-apps.folder';
const escapeQuery=s=>s.replace(/\\/g,'\\\\').replace(/'/g,"\\'");
const idPattern=/^[A-Za-z0-9_-]+$/;
const SIGNATURE_CONCURRENCY=6;
// Like Promise.all(items.map(fn)) with at most `limit` calls in flight; results keep input order.
export async function mapLimit(items,limit,fn){
  const results=new Array(items.length);let next=0;
  const worker=async()=>{while(next<items.length){const i=next++;results[i]=await fn(items[i],i);}};
  await Promise.all(Array.from({length:Math.min(limit,items.length)},worker));
  return results;
}
export function folderId(input) {
  const value=input.trim();
  if(idPattern.test(value)) return value;
  try { const u=new URL(value); if(u.hostname==='drive.google.com') {const id=u.pathname.match(/\/folders\/([A-Za-z0-9_-]+)/)?.[1] || u.searchParams.get('id');if(id&&idPattern.test(id)) return id;} } catch {}
  throw new Error('Paste a Google Drive folder link or folder ID.');
}
export class DriveReader {
  // Native browser fetch requires the Window receiver when stored as a method.
  constructor(token,{fetcher=globalThis.fetch.bind(globalThis),signal,cache}={}) { this.token=token;this.fetcher=fetcher;this.signal=signal;this.cache=cache; }
  async get(path,params={}) {
    const url=new URL(API+path);for(const [k,v] of Object.entries(params)) url.searchParams.set(k,v);
    let response;
    for(let attempt=0;attempt<3;attempt++) {
      try {
        response=await this.fetcher(url,{method:'GET',headers:{Authorization:`Bearer ${this.token}`},cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:this.signal});
      } catch(error) {
        if(error.name==='AbortError'||this.signal?.aborted)throw error;
        if(attempt===2) {
          const operation=path==='/files'?'folder listing':params.alt==='media'?'file download':'folder/file metadata';
          throw Object.assign(new Error(`The browser could not fetch Drive ${operation} after 3 attempts. Check the connection or browser network restrictions, then retry.`),{fatal:true});
        }
        await new Promise(resolve=>setTimeout(resolve,400*2**attempt));
        continue;
      }
      if(![429,500,502,503,504].includes(response.status)||attempt===2)break;
      await new Promise(resolve=>setTimeout(resolve,400*2**attempt));
    }
    if(response.status===401) throw Object.assign(new Error('Google access expired. Disconnect and connect again.'),{authExpired:true});
    if(!response.ok) {
      // Do not reflect Drive error bodies or request URLs (which can contain private IDs).
      const message=response.status===403?'Drive denied access. Check the account, read-only consent, and that Drive API is enabled.':response.status===404?'Folder or file unavailable to this Google account.':`Drive request failed (HTTP ${response.status}). Try refreshing.`;
      throw Object.assign(new Error(message),{fatal:true,accessDenied:[403,404].includes(response.status)});
    }
    return params.alt==='media'?response.text():response.json();
  }
  async list(q) {
    const files=[];let pageToken;
    do {
      const data=await this.get('/files',{q:`trashed = false and (${q})`,fields:'nextPageToken,incompleteSearch,files(id,name,mimeType,parents,version,modifiedTime,md5Checksum,size)',pageSize:'1000',supportsAllDrives:'true',includeItemsFromAllDrives:'true',...(pageToken?{pageToken}:{})});
      if(data.incompleteSearch)throw new Error('Drive returned an incomplete folder search. Paste the folder ID instead.');
      files.push(...data.files);pageToken=data.nextPageToken;
    }while(pageToken);
    return files;
  }
  children(ids) {return this.list(ids.map(id=>`'${escapeQuery(id)}' in parents`).join(' or '));}
  async findStores() {return this.list(`name = 'market-data' and mimeType = '${FOLDER}'`);}
  async readText(file) {
    const revision=fileRevision(file),key='file:'+file.id;
    if(revision&&this.cache){const cached=await this.cache.get(key);if(cached?.revision===revision)return cached.text;}
    const text=await this.get('/files/'+encodeURIComponent(file.id),{alt:'media',supportsAllDrives:'true'});
    this.signal?.throwIfAborted();
    if(revision&&this.cache)await this.cache.set(key,{revision,text});
    return text;
  }
  async readJSON(file) {return JSON.parse(await this.readText(file));}
  async snapshotSignature(rootId){
    // Only source inputs participate. Cache files and confirmation logs cannot
    // invalidate calculations; metadata scans never download snapshot bodies.
    const names=['_schema','groww.live_holdings','groww.dividend_report','groww.pnl_report','smallcase.constituents','portfolio.positions','market.prices'];
    const rootFolders=(await this.children([rootId])).filter(f=>f.mimeType===FOLDER);
    let folders=rootFolders.filter(f=>names.includes(f.name));
    // market-view's own captures (market-view-data/<dataset>/<partition>/…) count as sources too.
    const mvRoots=rootFolders.filter(f=>f.name===MV_FOLDER);
    if(mvRoots.length){const mv=(await this.children(mvRoots.map(f=>f.id))).filter(f=>f.mimeType===FOLDER&&MV_SOURCES.includes(f.name));folders=folders.concat(mv.map(f=>({...f,name:MV_FOLDER+'/'+f.name})));}
    const manifest=folders.map(f=>['folder',f.name,f.id]);let trustworthy=true;
    // Listings are independent, so run a few at a time (was ~30 sequential calls on every load).
    const datasets=await mapLimit([...names,...MV_SOURCES.map(d=>MV_FOLDER+'/'+d)].filter(dataset=>folders.some(f=>f.name===dataset)),SIGNATURE_CONCURRENCY,async dataset=>({dataset,children:await this.children(folders.filter(f=>f.name===dataset).map(f=>f.id))}));
    const partitionLists=[];
    for(const {dataset,children} of datasets){
      if(dataset.endsWith('_schema')){
        for(const f of children.filter(f=>f.name==='catalog.json')){const revision=fileRevision(f);if(!revision)trustworthy=false;manifest.push([dataset,f.id,f.name,revision]);}
      }else{
        const partitions=children.filter(f=>f.mimeType===FOLDER&&/^[A-Za-z0-9_-]+$/.test(f.name)&&(dataset!=='smallcase.constituents'||isBmPartition(f.name)));
        const groups=new Map();for(const f of partitions){manifest.push(['partition',dataset,f.name,f.id]);const group=groups.get(f.name)||[];group.push(f.id);groups.set(f.name,group);}
        for(const [partition,parents] of groups)partitionLists.push({dataset,partition,parents});
      }
    }
    for(const {dataset,partition,files} of await mapLimit(partitionLists,SIGNATURE_CONCURRENCY,async item=>({...item,files:await this.children(item.parents)})))
      for(const f of files.filter(f=>SNAPSHOT.test(f.name))){const revision=fileRevision(f);if(!revision)trustworthy=false;manifest.push([dataset,partition,f.id,f.name,revision]);}
    if(!trustworthy)return null;
    const canonical=manifest.map(row=>JSON.stringify(row)).sort();
    const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([rootId,canonical])));
    return 'sha256:'+Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
  }
  async load(rootId,onProgress=()=>{}) {
    const warnings=[];
    onProgress('Opening your Drive folder…',10);
    const root=await this.get('/files/'+encodeURIComponent(rootId),{fields:'id,name,mimeType,trashed',supportsAllDrives:'true'});
    if(root.mimeType!==FOLDER||root.trashed)throw new Error('Choose a Drive folder, not a file.');
    onProgress('Finding saved portfolio data…',20);
    const rootChildren=await this.children([rootId]);
    const datasets=new Map();
    for(const f of rootChildren.filter(f=>f.mimeType===FOLDER)) {const ids=datasets.get(f.name)||[];ids.push(f.id);datasets.set(f.name,ids);}
    // Check the published contract before interpreting source data.
    if(!datasets.has('_schema'))throw new Error('This folder has no _schema folder. Choose the root of the Market data store.');
    const schemaFiles=await this.children(datasets.get('_schema'));
    const catalogs=schemaFiles.filter(f=>f.name==='catalog.json').sort((a,b)=>a.id.localeCompare(b.id));
    if(!catalogs.length)throw new Error('The store catalog is missing.');
    onProgress('Checking data format…',30);
    const catalog=await this.readJSON(catalogs[0]);
    // market-view's own folder: positions and prices join the same dataset groups (newest file wins);
    // its catalog describes them, so the Market app's catalog never has to.
    let mvFolders=[];
    if(datasets.has(MV_FOLDER)){
      mvFolders=(await this.children(datasets.get(MV_FOLDER))).filter(f=>f.mimeType===FOLDER);
      const mvCatalog=mvFolders.some(f=>f.name==='_schema')?(await this.children(mvFolders.filter(f=>f.name==='_schema').map(f=>f.id))).filter(f=>f.name==='catalog.json').sort((a,b)=>a.id.localeCompare(b.id))[0]:null;
      if(mvCatalog)try{const mv=await this.readJSON(mvCatalog);if(mv?.store_version===1&&mv.datasets)catalog.datasets={...catalog.datasets,...mv.datasets};}catch(error){if(error.authExpired||error.fatal)throw error;warnings.push('market-view-data catalog unreadable; using the shared catalog.');}
      for(const f of mvFolders.filter(f=>['portfolio.positions','market.prices'].includes(f.name))){const ids=datasets.get(f.name)||[];ids.push(f.id);datasets.set(f.name,ids);}
    }
    if(catalog.store_version!==1||catalog.datasets?.['groww.live_holdings']?.version!==1||catalog.datasets['groww.live_holdings'].semantics!=='latest')throw new Error('This store version is not supported. Expected Market v1 holdings snapshots.');
    const snapshots=[],dividends=[],logs=[],reports=[],smallcases=[],positionSnapshots=[],priceSnapshots=[];let reportAccounts=[];
    const skip=()=>warnings.push('Skipped an invalid, unsupported or incomplete snapshot; a valid older capture may be shown.');
    for(const dataset of ['groww.live_holdings','groww.dividend_report','groww.pnl_report','smallcase.constituents','portfolio.positions','market.prices']) {
      if(!datasets.has(dataset))continue;
      if(['portfolio.positions','market.prices'].includes(dataset)&&(catalog.datasets?.[dataset]?.version!==1||catalog.datasets[dataset].semantics!=='latest')){warnings.push('Progressive schema unsupported; using legacy captures.');continue;}
      if(dataset==='smallcase.constituents'&&(catalog.datasets?.[dataset]?.version!==1||catalog.datasets[dataset].semantics!=='latest')){warnings.push('BM constituent schema unsupported; BM targets unavailable.');continue;}
      const partitions=await this.children(datasets.get(dataset));
      const groups=new Map();
      for(const p of partitions.filter(p=>p.mimeType===FOLDER)) {if(!/^[A-Za-z0-9_-]+$/.test(p.name))continue;const ids=groups.get(p.name)||[];ids.push(p.id);groups.set(p.name,ids);}
      if(dataset==='groww.pnl_report')reportAccounts=[...groups.keys()];
      let completed=0;
      const index=['groww.live_holdings','groww.dividend_report','groww.pnl_report','smallcase.constituents','portfolio.positions','market.prices'].indexOf(dataset);
      for(const [partition,ids] of groups) {
        if(dataset==='smallcase.constituents'&&!isBmPartition(partition))continue;
        const label={'groww.live_holdings':'holdings','groww.dividend_report':'dividends','groww.pnl_report':'purchase lots','smallcase.constituents':'BM targets','portfolio.positions':'position reconciliations','market.prices':'shared price observations'}[dataset];
        onProgress(`Loading ${label}…`,35+index*8+(completed++/groups.size)*8);
        const files=(await this.children(ids)).filter(f=>SNAPSHOT.test(f.name));
        if(['portfolio.positions','market.prices'].includes(dataset)){
          const doc=await newestValid(files,f=>this.readJSON(f),dataset,partition,skip);
          if(doc)(dataset==='portfolio.positions'?positionSnapshots:priceSnapshots).push(doc);
        }else if(dataset==='smallcase.constituents'){
          const doc=await newestValid(files,f=>this.readJSON(f),dataset,partition,skip);
          if(doc){
            smallcases.push(doc);const seen=new Set([doc.content_hash]);
            const older=files.filter(f=>f.id!==doc.fileId&&f.name<files.find(f=>f.id===doc.fileId).name).sort((a,b)=>b.name.localeCompare(a.name));
            for(const file of older){
              const previous=await newestValid([file],f=>this.readJSON(f),dataset,partition,skip);
              if(previous&&!seen.has(previous.content_hash)){smallcases.push(previous);seen.add(previous.content_hash);}
            }
          }else warnings.push('No readable BM constituents capture; BM targets unavailable.');
        } else if(dataset==='groww.live_holdings') {
          const doc=await newestValid(files,f=>this.readJSON(f),dataset,partition,skip);
          if(doc)snapshots.push(doc);else warnings.push(`No readable holdings capture for ${partition}; account excluded from totals.`);
        } else if(dataset==='groww.pnl_report'){
          if(catalog.datasets?.[dataset]?.version!==1){warnings.push('P&L lot schema unsupported; XIRR unavailable.');continue;}
          for(const file of files)try{reports.push(validateSnapshot(await this.readJSON(file),dataset,partition));}catch(error){if(error.authExpired||error.fatal)throw error;skip();}
        } else {
          if(catalog.datasets?.[dataset]?.version!==1||catalog.datasets[dataset].semantics!=='cumulative') {warnings.push('Dividend report schema is unsupported; credits omitted.');continue;}
          const hashes=new Set();
          for(const f of files.sort((a,b)=>a.id.localeCompare(b.id)))try {
            const doc=validateSnapshot(await this.readJSON(f),dataset,partition);
            if(!hashes.has(doc.content_hash)){dividends.push(doc);hashes.add(doc.content_hash);}
          }catch(e){if(e.authExpired||e.fatal)throw e;skip();}
        }
      }
    }
    if(datasets.has(MV_FOLDER)){
      onProgress('Loading market-view captures…',88);
      const mvSets=new Map();for(const f of mvFolders.filter(f=>MV_DATASETS[f.name])){const ids=mvSets.get(f.name)||[];ids.push(f.id);mvSets.set(f.name,ids);}
      for(const [dataset,ids] of mvSets){
        const groups=new Map();for(const p of (await this.children(ids)).filter(p=>p.mimeType===FOLDER&&/^[a-z0-9_-]+$/.test(p.name))){const g=groups.get(p.name)||[];g.push(p.id);groups.set(p.name,g);}
        for(const [partition,parents] of groups){
          if(dataset==='bm.weights'&&!isBmPartition(partition))continue;
          const files=(await this.children(parents)).filter(f=>SNAPSHOT.test(f.name)).sort((a,b)=>b.name.localeCompare(a.name));
          // P&L: newest valid only. BM: every capture, so a dropped stock can be shown as removed.
          // Dividends: every saved report (each covers one financial year so far); credits are de-duplicated later.
          for(const file of dataset==='pnl.lots'?files:files.slice(0,dataset==='dividends'?60:24)){
            try{const doc=validateSnapshot(await this.readJSON(file),dataset,partition);
              if(dataset==='pnl.lots'){reports.push(lotsAsReport(doc));break;}
              if(dataset==='dividends'){if(!dividends.some(d=>d.content_hash===doc.content_hash&&d.partition===partition))dividends.push(dividendsAsReport(doc));continue;}
              if(!smallcases.some(s=>s.content_hash===doc.content_hash))smallcases.push(weightsAsSmallcase(doc));
            }catch(error){if(error.authExpired||error.fatal)throw error;skip();}
          }
        }
      }
    }
    onProgress('Checking capture dates…',90);
    if(datasets.has('_log')) {
      for(const f of (await this.children(datasets.get('_log'))).filter(f=>f.name.endsWith('.jsonl'))) {
        const text=await this.readText(f);
        for(const line of text.split('\n')) if(line.trim())try{logs.push(JSON.parse(line));}catch{warnings.push('An incomplete confirmation log entry was ignored.');}
      }
    }
    const progressive=await materializePositions(snapshots,positionSnapshots,priceSnapshots);
    snapshots.splice(0,snapshots.length,...progressive.snapshots);warnings.push(...progressive.warnings);
    for(const s of snapshots) {
      s.confirmedAt=confirmationAt(s,logs);
      const age=(Date.now()-Date.parse(s.confirmedAt))/36e5;
      const maxAge=catalog.datasets['groww.live_holdings'].max_age_hours;
      if(typeof maxAge==='number'&&age>maxAge)warnings.push(`${s.partition}: last confirmed over ${maxAge} hours ago. Saved prices may be stale.`);
      if(Date.parse(s.confirmedAt)>Date.now()+300000)warnings.push(`${s.partition}: confirmation timestamp is in the future; check the writer's clock.`);
    }
    const missing=reportAccounts.filter(a=>!snapshots.some(s=>s.partition===a));
    if(missing.length)warnings.push(`Report-only accounts excluded (no holdings capture): ${missing.join(', ')}. This reader does not reconstruct lots from P&L workbooks.`);
    if(!snapshots.length)throw new Error('No readable holdings snapshots in this store. Publish groww.live_holdings captures from Market first.');
    onProgress('Preparing your dashboard…',98);
    return {root,snapshots,dividends,reports,smallcases,progressiveSources:progressive.sources,warnings:[...new Set(warnings)],loadedAt:new Date().toISOString()};
  }
}
