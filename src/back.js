// The phone's Back closes what is open before it leaves the app: one history entry per layer.
// Entries are added as a layer opens (a tap), because browsers skip ones added without one.
export class BackStack{
 constructor({history=globalThis.history,depth,closeTop}){Object.assign(this,{history,depth,closeTop});this.pushed=0;this.returning=false;}
 sync(){
  if(this.returning)return;
  const want=this.depth();
  while(this.pushed<want){this.history.pushState({layer:++this.pushed},'');}
  if(this.pushed>want){const extra=this.pushed-want;this.pushed=want;this.returning=true;this.history.go(-extra);}
 }
 popped(){
  if(this.returning){this.returning=false;return this.sync();}
  if(!this.pushed)return;
  this.pushed--;
  if(this.depth()>this.pushed)this.closeTop();
  this.sync();
 }
}
