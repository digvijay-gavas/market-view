// Market View's part of View Back (the shared PC host, ../view-back): Collector Admin as a page of
// View Back Admin (plus the extension's /runner and /bridge/* paths), the collector's schedule on
// View Back's one Windows task, and `view-back dev market-view`. Pieces load only when used.
export const module={
 name:'market-view',
 title:'Market View collector',
 async admin(ctx){return (await import('./automation/admin.mjs')).collectorAdmin(ctx);},
 schedule:{
  host:true, // collection opens Chrome on View Back Admin's /runner page
  async triggers(){const [{collectorTriggers},{readJSON},{defaultHome}]=await Promise.all([import('./automation/task.mjs'),import('./automation/worker.mjs'),import('./automation/vault.mjs')]);const {join}=await import('node:path');return collectorTriggers(await readJSON(join(defaultHome(),'config.json'),null));},
  async run(){return (await import('./automation/cli.mjs')).scheduledRun();},
 },
 // A daily capture that waited for Google may run again at the next wake.
 async onGoogleConnected(){const {AdminService}=await import('./automation/admin-service.mjs'),{defaultHome}=await import('./automation/vault.mjs');await new AdminService(defaultHome()).googleConnected();},
 async dev(ctx,options){return (await import('./scripts/dev-local.mjs')).startDevLocal(ctx,options);},
};
