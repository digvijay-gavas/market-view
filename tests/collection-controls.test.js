import {test} from 'node:test';
import assert from 'node:assert/strict';
import {AdminService} from '../automation/admin-service.mjs';
import {collectorTriggers} from '../automation/task.mjs';
import {duePlan} from '../automation/schedule.mjs';
const calendar={years:[2026],holidays:[]};
function fixture(enabled=false){
 const calls=[],config={version:1,enabled,rootId:'synthetic',accounts:[{id:'a'}],schedule:{open:'09:15',close:'15:30',intervalSeconds:600,jitterSeconds:60},priceProvider:'groww-public',browserChannel:'chrome'},state={};
 const service=new AdminService('synthetic-home',{readJSON:async path=>path.endsWith('config.json')?config:state,atomicJSON:async(path,value)=>Object.assign(path.endsWith('config.json')?config:state,value),openVault:async()=>({data:{accounts:{}},save:async()=>{}}),lock:async()=>async()=>{},scheduleInstalled:async()=>true,googleStatus:async()=>({connected:true}),refreshSchedule:async()=>calls.push(['schedule',collectorTriggers(config)]),accessToken:async()=>'t',reader:()=>({get:async()=>({mimeType:'application/vnd.google-apps.folder',capabilities:{canAddChildren:true}})})});
 return {service,config,calls};
}
test('the collector wakes every minute inside its window plus the daily capture, and not at all while paused',()=>{
 const config={enabled:true,schedule:{open:'10:00',close:'12:30'}};
 assert.deepEqual(collectorTriggers(config),[{from:'10:00',to:'12:30'},{daily:'20:00'}]);
 assert.deepEqual(collectorTriggers({...config,schedule:{...config.schedule,dailyCaptureAt:'21:15'}}),[{from:'10:00',to:'12:30'},{daily:'21:15'}]);
 assert.deepEqual(collectorTriggers({...config,schedule:{...config.schedule,dailyCapture:false}}),[{from:'10:00',to:'12:30'}]);
 assert.deepEqual(collectorTriggers({...config,enabled:false}),[]);assert.deepEqual(collectorTriggers(null),[]);
});
test('pause takes the collector off the View Back task; start puts it back with its window',async()=>{
 const f=fixture();await f.service.startSchedule();await f.service.pause();
 assert.deepEqual(f.calls,[['schedule',[{from:'09:15',to:'15:30'},{daily:'20:00'}]],['schedule',[]]]);assert.equal(f.config.enabled,false);
});
test('collection settings save window and price toggle, reinstalling the task only while running',async()=>{
 const paused=fixture();await paused.service.saveFrequency({minutes:15,positionsCadence:'daily',open:'10:00',close:'14:00',pricesEnabled:false});
 assert.equal(paused.config.schedule.open,'10:00');assert.equal(paused.config.schedule.close,'14:00');assert.equal(paused.config.pricesEnabled,false);assert.deepEqual(paused.calls,[]);
 await assert.rejects(paused.service.saveFrequency({minutes:15,positionsCadence:'daily',open:'14:00',close:'10:00'}),/INVALID_COLLECTION_WINDOW/);
 const running=fixture(true);await running.service.saveFrequency({minutes:15,positionsCadence:'daily',open:'09:30',close:'15:00'});assert.deepEqual(running.calls[0],['schedule',[{from:'09:30',to:'15:00'},{daily:'20:00'}]]);
});
test('with prices off, automatic runs happen only while positions are missing today',()=>{
 const now=new Date('2026-11-23T05:00:00Z'),config={enabled:true,pricesEnabled:false,schedule:{open:'09:15',close:'15:30'},accounts:[{id:'a'}]};
 assert.equal(duePlan(config,{},calendar,now).due,true);
 assert.equal(duePlan(config,{positions:{a:{day:'2026-11-23'}}},calendar,now).reason,'POSITIONS_CURRENT');
 assert.equal(duePlan({...config,pricesEnabled:true},{positions:{a:{day:'2026-11-23'}}},calendar,now).due,true);
});
import {dailyDue} from '../automation/schedule.mjs';
test('daily capture: due once per IST day from its time, holidays included',()=>{
 const config={enabled:true,schedule:{open:'09:15',close:'15:30'}};
 const sunday8pm=new Date('2026-11-22T14:31:00Z'),sunday7pm=new Date('2026-11-22T13:29:00Z');
 assert.equal(dailyDue(config,{},sunday8pm).due,true,'runs on a non-market day');assert.equal(dailyDue(config,{},sunday7pm).reason,'NOT_DUE');
 assert.equal(dailyDue(config,{dailyCapture:{day:'2026-11-22'}},sunday8pm).reason,'DAILY_CAPTURE_DONE');
 assert.equal(dailyDue({...config,enabled:false},{},sunday8pm).reason,'DISABLED');
 assert.equal(dailyDue({...config,schedule:{...config.schedule,dailyCapture:false}},{},sunday8pm).reason,'DAILY_CAPTURE_OFF');
 assert.equal(dailyDue({...config,schedule:{...config.schedule,dailyCaptureAt:'06:30'}},{},sunday7pm).due,true);
 // Missed slots are caught up by the next run (e.g. the 09:15 tick after a missed 20:00), once.
 const mondayMorning=new Date('2026-11-23T03:45:00Z'),mondayNight=new Date('2026-11-23T14:30:00Z');
 assert.deepEqual(dailyDue(config,{dailyCapture:{day:'2026-11-21'}},mondayMorning),{due:true,day:'2026-11-22',catchUp:true});
 assert.equal(dailyDue(config,{dailyCapture:{day:'2026-11-22'}},mondayMorning).reason,'DAILY_CAPTURE_DONE');
 assert.deepEqual(dailyDue(config,{dailyCapture:{day:'2026-11-22'}},mondayNight),{due:true,day:'2026-11-23',catchUp:false});
 assert.equal(dailyDue(config,{dailyCapture:{day:'2026-11-23'}},mondayNight).reason,'DAILY_CAPTURE_DONE');
 assert.equal(dailyDue(config,{},mondayMorning).reason,'NOT_DUE','a fresh install waits for its first slot');
 // A failed attempt for the slot: ordinary errors wait an hour; errors only the user can fix wait for them.
 const failed=(error,at)=>({dailyCapture:{day:'2026-11-21'},dailyAttempt:{day:'2026-11-22',at,error}});
 assert.equal(dailyDue(config,failed('SYNC_FAILED','2026-11-23T03:30:00Z'),mondayMorning).reason,'RETRY_LATER');
 assert.equal(dailyDue(config,failed('SYNC_FAILED','2026-11-23T02:40:00Z'),mondayMorning).due,true,'retried after an hour');
 assert.equal(dailyDue(config,failed('GOOGLE_LOGIN_REQUIRED','2026-11-22T03:00:00Z'),mondayMorning).reason,'WAITING_FOR_USER');
 assert.deepEqual(dailyDue(config,failed('GOOGLE_LOGIN_REQUIRED','2026-11-22T03:00:00Z'),mondayNight),{due:true,day:'2026-11-23',catchUp:false},'the next day slot is tried again');
});
test('evening-only positions: market-hours runs fetch prices but never positions',()=>{
 const config={enabled:true,accounts:[{id:'a'}],positionsCadence:'evening',schedule:{open:'09:15',close:'15:30'}};
 const plan=duePlan(config,{},calendar,new Date('2026-11-24T05:00:00Z'));assert.equal(plan.due,true);assert.deepEqual(plan.positions,[]);
 assert.deepEqual(duePlan(config,{},calendar,new Date('2026-11-24T05:00:00Z'),true).positions,['a'],'the daily capture (forced) still collects positions');
});
