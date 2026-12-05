export class LoadingMotion {
 state:'entry'|'loading'|'complete'|'done'='entry';time=0;private finished=false;
 ready(){this.finished=true;if(this.state==='loading'){this.state='complete';this.time=0;}}
 tick(dt:number){
  if(!Number.isFinite(dt)||dt<=0||this.state==='done')return;
  this.time+=dt;
  if(this.state==='entry'&&this.time>=.8333333134651184){this.time=0;this.state=this.finished?'complete':'loading';}
  else if(this.state==='loading')this.time%=2;
  else if(this.state==='complete'&&this.time>=1-1e-8){this.time=1;this.state='done';}
 }
}
