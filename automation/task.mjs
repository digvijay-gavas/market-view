// Scheduling goes through View Back's one Windows task (ARC-0004). The collector only says when the
// PC should wake: every minute inside the collection window, plus the daily capture (default 20:00
// IST, every day, holidays included, to keep every profile's sign-ins active). On each wake the
// worker still checks holidays and due time.
export function collectorTriggers(config){
 if(!config?.enabled)return [];
 const s=config.schedule||{};
 return [{from:s.open||'09:15',to:s.close||'15:30'},...(s.dailyCapture===false?[]:[{daily:s.dailyCaptureAt||'20:00'}])];
}
const viewBack=async()=>(await import('./view-back.mjs')).viewBack();
// Rewrites the View Back task from every app's triggers (it is disabled when none needs it).
// Under `node --test` the real Windows task must never change.
export async function refreshSchedule(){if(process.env.NODE_TEST_CONTEXT)throw new Error('REAL_TASK_UNTOUCHABLE_IN_TESTS');return (await viewBack()).applySchedule();}
export async function scheduleInstalled(){try{const task=await (await viewBack()).scheduleStatus();return Boolean(task?.enabled);}catch{return false;}}
export async function googleStatus(){try{return await (await viewBack()).google().status();}catch{return {connected:false};}}
