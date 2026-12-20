// Market View's part of View Back (the shared PC host, ../view-back): Collector Admin as a described
// page of View Back Admin (plus the extension's /runner and /bridge/* paths), the collector's schedule
// on View Back's one Windows task, and the developer viewer, declared as data. Code loads only when used.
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
 // `view-back dev market-view [--write]` (npm run dev:local): the viewer from src/ with sign-in bypassed.
 // Writes are off unless --write, so dev code never overwrites the shared cache production reads.
 viewer:{
  port:Number(process.env.PORT||5174),
  serve:['src/'],
  replace:[['<script src="https://accounts.google.com/gsi/client" async defer></script>',''],['__BUILD_VERSION__','local dev']],
  readScope:'https://www.googleapis.com/auth/drive.readonly',
  files:{'/src/config.js':async()=>{const {PRICE_PROXY_URL}=await import('./src/config.js');return 'export const PRICE_PROXY_URL='+JSON.stringify(process.env.MV_PRICE_PROXY_URL??PRICE_PROXY_URL)+';\nexport const oauthConfig=null;\n';}},
  steps:[{visible:'connect-panel'},{fill:'client-id',value:'local-dev.apps.googleusercontent.com'},{click:'connect'}],
 },
};
