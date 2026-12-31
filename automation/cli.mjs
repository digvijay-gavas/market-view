#!/usr/bin/env node
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createInterface} from 'node:readline/promises';
import {pathToFileURL} from 'node:url';
import {Vault,defaultHome,outsideRepo,atomicJSON,portableSeal,portableOpen} from './vault.mjs';
import {run,readJSON,lock,validateConfig} from './worker.mjs';
import {openProfile,waitReady,filterState,HOLDINGS_URL} from './browser.mjs';
import {accessToken} from './drive.mjs';
import {DriveReader} from '../src/drive.js';
import {refreshSchedule} from './task.mjs';
// Windows tools by full path: Git Bash and similar shells put their own whoami first on PATH.
const sys32=name=>process.platform==='win32'?(process.env.SystemRoot||'C:/Windows')+'/System32/'+name:name;
const exec=promisify(execFile);
function option(args,key,fallback){const i=args.indexOf('--'+key);return i<0?fallback:args[i+1];}
export function secretPrompt(prompt){
 if(!process.stdin.isTTY)throw new Error('A real terminal is required for secret entry. Never pass PINs or master passphrases in command arguments.');
 process.stdout.write(prompt);let value='';process.stdin.setRawMode(true);process.stdin.resume();
 return new Promise((resolvePrompt,reject)=>{const done=(error)=>{process.stdin.off('data',onData);process.stdin.setRawMode(false);process.stdin.pause();process.stdout.write('\n');error?reject(error):resolvePrompt(value);};const onData=b=>{for(const c of b.toString()){if(c==='\r'||c==='\n')return done();if(c==='\u0003')return done(new Error('CANCELLED'));if(c==='\u007f'||c==='\b')value=value.slice(0,-1);else if(c>=' '&&value.length<8192)value+=c;}};process.stdin.on('data',onData);});
}
async function confirm(text){const io=createInterface({input:process.stdin,output:process.stdout});try{return (await io.question(text+' [yes/no] ')).trim().toLowerCase()==='yes';}finally{io.close();}}
export async function protectHome(home){
 await mkdir(home,{recursive:true,mode:0o700});if(process.platform!=='win32')return;
 const output=(await exec(sys32('whoami.exe'),['/user','/fo','csv','/nh'],{windowsHide:true})).stdout,sid=output.match(/S-1-\d+(?:-\d+)+/)?.[0];
 if(!sid)throw new Error('WINDOWS_IDENTITY_REQUIRED');await exec(sys32('icacls.exe'),[home,'/inheritance:r','/grant:r','*'+sid+':(OI)(CI)F','*S-1-5-18:(OI)(CI)F'],{windowsHide:true});
}
// One wake of View Back's scheduled task: the market-window minutes, plus the daily capture
// (default 20:00 IST, every day). After the daily capture, rebuild the overview history (never
// blocks or fails the capture).
export async function scheduledRun(home=defaultHome()){
 const {managedRun}=await import('./managed.mjs'),{dailyDue}=await import('./schedule.mjs');
 const config=await readJSON(join(home,'config.json'),null);if(!config)return {ran:false,reason:'NOT_INITIALIZED'};
 const state=await readJSON(join(home,'state.json'),{}),daily=dailyDue(validateConfig(config),state);
 const result=daily.due?await managedRun(home,{force:true,positionsNow:true,scheduled:true,daily:daily.day}):await managedRun(home);
 let historyResult=null;if(daily.due)try{const {history}=await import('./worker.mjs');historyResult=await history(home);}catch(error){historyResult={error:String(error.message||error)};}
 // A few holdings a day, inside the Windows task's time limit (ARC-0007). config.analysis: false stops it.
 let analysisResult=null;if(daily.due&&config.analysis!==false)try{const {analyse}=await import('./analyse.mjs');analysisResult=await analyse(home,{limit:2,budgetMs:6*60000});}catch(error){analysisResult={error:String(error.message||error).slice(0,80)};}
 // Buy more and exit signals, every 5 minutes in market hours (ARC-0008). config.signals: false stops it.
 let signalResult=null;try{const {signals}=await import('./signals.mjs');signalResult=await signals(home);}catch(error){signalResult={error:String(error.message||error).slice(0,80)};}
 return {ran:result.ran,reason:result.reason,daily:daily.due,history:historyResult,analysis:analysisResult,signals:signalResult};
}
export async function main(args=process.argv.slice(2)){
 const command=args[0]||'help',home=outsideRepo(option(args,'home',defaultHome())),configPath=join(home,'config.json');
 if(command==='help'){console.log('collector init | pin ACCOUNT | login ACCOUNT | run [--force] [--positions-now] [--dry-run] | scheduled | status | enable | disable | install | analyse [--limit N|--all] [--only slug,slug] | signals | alerts-key | alerts-test | export FILE | import FILE\nGoogle sign-in, the admin page and the scheduled task belong to View Back (npm run admin).\nAll commands accept --home PRIVATE_DIRECTORY. Secrets are entered through masked terminal prompts, never CLI arguments.');return;}
 if(command==='init'){
  if(await readJSON(configPath,null))throw new Error('CONFIG_ALREADY_EXISTS');await protectHome(home);
  const accounts=String(option(args,'accounts','self')).split(',').map(id=>({id:id.trim(),enabled:true}));
  const config=validateConfig({version:1,enabled:false,rootId:option(args,'root',''),accounts,schedule:{open:'09:15',close:'15:30',intervalSeconds:600,jitterSeconds:60},priceProvider:'groww-public',browserChannel:'chrome',legacyCompatibility:true});
  const vault=await new Vault(home).open(true);await vault.save();await atomicJSON(configPath,config);console.log('Initialized encrypted collector state:',home);return;
 }
 if(command==='analyse'){const {analyse}=await import('./analyse.mjs'),limit=option(args,'limit',''),only=option(args,'only','');console.log(JSON.stringify(await analyse(home,{limit:args.includes('--all')?Infinity:Number(limit)||3,only:only?only.split(','):null,log:line=>console.log(line)})));return;}
 if(command==='signals'){const {signals}=await import('./signals.mjs');console.log(JSON.stringify(await signals(home,{force:true})));return;}
 if(command==='alerts-key'){const {publishPushKey}=await import('./signals.mjs');console.log(JSON.stringify(await publishPushKey(home)));return;}
 if(command==='alerts-test'){const {testPush}=await import('./signals.mjs');console.log(JSON.stringify(await testPush(home)));return;}
 if(command==='scheduled'){console.log(JSON.stringify(await scheduledRun(home)));return;}
 if(command==='script'){const {scriptCommand}=await import('./script-cli.mjs');console.log(JSON.stringify(await scriptCommand(home,args.slice(1)),null,2));return;}
 if(command==='core'){const {coreList}=await import('./worker.mjs');console.log(JSON.stringify(await coreList(home),null,2));return;}
 if(command==='history'){const {history}=await import('./worker.mjs');console.log(JSON.stringify(await history(home),null,2));return;}
 if(command==='run'){const result=await run(home,{force:args.includes('--force'),positionsNow:args.includes('--positions-now'),dryRun:args.includes('--dry-run')});console.log(JSON.stringify({ran:result.ran,reason:result.reason,checkpoint:result.checkpoint},null,2));return;}
 if(command==='status'){const config=await readJSON(configPath,null),state=await readJSON(join(home,'state.json'),{});console.log(JSON.stringify({home,enabled:config?.enabled,rootConfigured:Boolean(config?.rootId),accounts:config?.accounts.map(a=>({id:a.id,state:state.blocked?.[a.id]||state.accounts?.[a.id]||'not_enrolled',lastPosition:state.positions?.[a.id]?.capturedAt})),lastRunAt:state.lastRunAt,nextRunAt:state.nextRunAt,lastError:state.lastError},null,2));return;}
 const config=validateConfig(await readJSON(configPath,null));
 if(command==='disable'){config.enabled=false;await atomicJSON(configPath,config);await refreshSchedule();console.log('Collector disabled.');return;}
 const release=await lock(home);if(!release)throw new Error('COLLECTOR_BUSY');
 try{
  const vault=await new Vault(home).open();
  if(command==='pin'){
   const account=config.accounts.find(a=>a.id===args[1]);if(!account)throw new Error('UNKNOWN_ACCOUNT');const pin=await secretPrompt('Groww PIN for '+account.id+' (hidden): ');if(!/^\d{4}$/.test(pin))throw new Error('PIN_MUST_HAVE_FOUR_DIGITS');
   vault.data.accounts[account.id]||={};vault.data.accounts[account.id].pin=pin;await vault.save();console.log('PIN saved encrypted. Use login to verify the profile and clear any PIN block.');
  }else if(command==='login'){
   const account=config.accounts.find(a=>a.id===args[1]);if(!account)throw new Error('UNKNOWN_ACCOUNT');
   const secret=vault.data.accounts[account.id]||={};
   const context=await openProfile(home,account.id,{channel:config.browserChannel,headless:false,profilePath:account.profileDirectory,restore:!account.profileDirectory&&secret.restore?secret.storageState:null});
   try{const page=context.pages()[0]||await context.newPage();await page.goto(HOLDINGS_URL,{waitUntil:'domcontentloaded'});console.log('Sign in to Groww in the dedicated '+account.id+' profile. Complete any OTP yourself.');await waitReady(page,{interactive:true,timeoutMs:900000});
    if(!await confirm('Confirm that the visible Groww account belongs to '+account.id+'?'))throw new Error('ACCOUNT_NOT_CONFIRMED');
    secret.bound=true;secret.restore=false;secret.pinAttemptPending=false;secret.storageState=filterState(await context.storageState({indexedDB:true}));await vault.save();const state=await readJSON(join(home,'state.json'),{});if(state.blocked)delete state.blocked[account.id];await atomicJSON(join(home,'state.json'),state);console.log('Dedicated account profile enrolled.');
   }finally{await context.close();}
  }else if(command==='api-token'){
   vault.data.growwApi={token:await secretPrompt('Groww official API access token (hidden): ')};await vault.save();console.log('API token saved encrypted. Provider configuration remains in config.json.');
  }else if(command==='enable'){
   if(!config.rootId){const reader=new DriveReader(await accessToken()),folders=await reader.findStores();if(folders.length!==1)throw new Error('SET_EXACT_ROOT_ID_IN_CONFIG');config.rootId=folders[0].id;}
   await accessToken();config.enabled=true;await atomicJSON(configPath,config);console.log('Collector enabled. Positions need one-time account enrollment; shared quote refresh can reuse existing snapshots.');
  }else if(command==='install'){
   if(!config.enabled||!config.rootId)throw new Error('ENABLE_COLLECTOR_FIRST');await accessToken();console.log('Scheduled task:',JSON.stringify(await refreshSchedule()));
  }else if(command==='export'){
   const dest=outsideRepo(args[1]);const password=await secretPrompt('Transfer master passphrase (12+ characters, hidden): ');if(password!==await secretPrompt('Confirm passphrase (hidden): '))throw new Error('PASSPHRASES_DIFFER');
   await writeFile(dest,JSON.stringify(portableSeal({version:1,config:{...config,enabled:false},secrets:vault.data},password)),{mode:0o600,flag:'wx'});console.log('Encrypted transfer bundle created. Store it privately; do not upload it to market-data or Git.');
  }else if(command==='import'){
   if(Object.values(vault.data.accounts||{}).some(a=>a.bound))throw new Error('IMPORT_REQUIRES_NEW_EMPTY_VAULT');
   const password=await secretPrompt('Transfer master passphrase (hidden): ');const bundle=portableOpen(JSON.parse(await readFile(outsideRepo(args[1]),'utf8')),password);
   validateConfig(bundle.config);if(bundle.version!==1||!bundle.secrets?.accounts)throw new Error('INVALID_TRANSFER_BUNDLE');
   for(const account of bundle.config.accounts){delete account.profileDirectory;delete account.legacyProfileHint;}
   for(const secret of Object.values(bundle.secrets.accounts)){secret.restore=true;secret.pinAttemptPending=false;delete secret.extension;if(bundle.config.collectionMode==='extension')secret.bound=false;}
   delete bundle.secrets.google;delete bundle.secrets.desktopClient;vault.data=bundle.secrets;await vault.save();await atomicJSON(configPath,{...bundle.config,enabled:false});console.log('Transfer imported and re-encrypted for this Windows user. Fresh Groww login may still be required. Scheduling remains disabled.');
  }else throw new Error('UNKNOWN_COMMAND');
 }finally{await release();}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)main().catch(error=>{const message=/^[A-Z_]+$/.test(error.message||'')?error.message:'SETUP_OR_RUNTIME_ERROR';console.error(message);process.exitCode=1;});
