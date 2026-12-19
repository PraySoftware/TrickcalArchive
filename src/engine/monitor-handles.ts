import {Graphics, Point, Rectangle, type Application} from 'pixi.js';
import type {StoryScene} from '../render/scene.ts';
import type {StoryPlayer} from './story.ts';
import {characterTransform} from '../render/model.ts';

type Values=Record<string,number>;
type Selection={event:number;group:'camera'|'actors';index:number;values:Values;token:number};
type Grip='move'|'scale'|'rotate';
type Handle={kind:Grip;x:number;y:number};
const clamp=(value:number,min:number,max:number)=>Math.min(max,Math.max(min,value));

/** Authoring overlays live above the program image, in renderer screen coordinates. */
export function monitorHandles(app:Application,scene:StoryScene,player:StoryPlayer,commit:(token:number,values:Values)=>void){
  const overlay=new Graphics();
  overlay.eventMode='none';app.stage.addChild(overlay);
  const canvas=app.view as HTMLCanvasElement;
  let selection:Selection|null=null,active=true,geometry='',grips:Handle[]=[],box=new Rectangle();
  type Gesture={id:number;start:Point;grip:Grip;center:Point;bounds:Rectangle;apply:(v:Values)=>void;restore:()=>void;
    calculate:(p:Point,ratio:number,angle:number)=>Values;result?:Values};
  let gesture:Gesture|undefined;
  function valid(){
    return active&&selection&&Number(player.snapshot().event?.Uid)===selection.event&&player.snapshot().phase!=='choice';
  }
  function draw(){
    if(gesture)return;
    if(!valid()){overlay.clear();geometry='';grips=[];return;}
    const {group,index,values}=selection!;
    const w=app.screen.width,h=app.screen.height,margin=10;
    if(w<35||h<35)return;
    let movable=true,scalable=true,rotatable=true;
    if(group==='actors'){
      const actor=scene.actors.getActorView(index);
      if(!actor||!actor.visible){overlay.clear();geometry='';grips=[];return;}
      const b=actor.getBounds();
      const x1=clamp(b.left,margin,w-margin),x2=clamp(b.right,margin,w-margin);
      const y1=clamp(b.top,margin,h-margin),y2=clamp(b.bottom,margin,h-margin);
      if(x2<=x1||y2<=y1){overlay.clear();geometry='';grips=[];return;}
      box=new Rectangle(x1,y1,x2-x1,y2-y1);
    }else{
      const type=values.CameraType;
      movable=[1,2,3,4,5,6,7,8,9,10,14,16,17,18,21].includes(type);
      scalable=[19,21].includes(type);rotatable=type===15;
      if(!movable&&!scalable&&!rotatable){overlay.clear();geometry='';grips=[];return;}
      box=new Rectangle(w*.10,h*.12,w*.8,h*.76);
    }
    const state=[group,index,box.x,box.y,box.width,box.height,movable,scalable,rotatable].join('/');
    if(state===geometry)return;
    geometry=state;grips=[];
    const {x,y,width,height}=box,cx=x+width/2,cy=y+height/2;
    overlay.clear().lineStyle(2,0xc6ed8e,.95).drawRect(x,y,width,height);
    if(movable)grips.push({kind:'move',x:cx,y:cy});
    if(scalable)grips.push({kind:'scale',x:x+width,y:y+height});
    if(rotatable)grips.push({kind:'rotate',x:cx,y:Math.max(9,y-9)});
    for(const g of grips){
      overlay.lineStyle(2,0xf5ffe3).beginFill(0x4c6936,.95);
      if(g.kind==='scale')overlay.drawRect(g.x-5,g.y-5,10,10);
      else overlay.drawCircle(g.x,g.y,7);
      overlay.endFill();
      if(g.kind==='move')overlay.moveTo(g.x-4,g.y).lineTo(g.x+4,g.y).moveTo(g.x,g.y-4).lineTo(g.x,g.y+4);
    }
  }
  function cancel(){
    const old=gesture;gesture=undefined;
    if(old){old.restore();if(canvas.hasPointerCapture(old.id))canvas.releasePointerCapture(old.id);}
    geometry='';draw();
  }
  const pos=(e:PointerEvent)=>{
    const r=canvas.getBoundingClientRect();
    return new Point((e.clientX-r.left)*app.screen.width/r.width,(e.clientY-r.top)*app.screen.height/r.height);
  };
  function begin(grip:Grip,start:Point,id:number):Gesture|undefined{
    const {index,group,values}=selection!,bounds=box.clone(),center=new Point(box.x+box.width/2,box.y+box.height/2);
    if(group==='actors'){
      const actor=scene.actors.getActorView(index),uid=player.snapshot().characters?.Characters[index];
      if(!actor||!uid)return;
      const origin=actor.position.clone(),scale=actor.scale.clone(),rotation=actor.rotation,parent=actor.parent;
      const native=characterTransform(index,uid,{x:values.PosX,y:values.PosY,scale:values.Scale});
      const local=parent.toLocal(start),baseScale=values.Scale||1;
      return {id,start,grip,center,bounds,calculate(p,ratio,angle):Values{
        if(grip==='scale')return {Scale:baseScale*ratio};
        if(grip==='rotate')return {Rotation:(values.Rotation||0)-angle*180/Math.PI};
        const q=parent.toLocal(p);
        return {PosX:native.x+q.x-local.x,PosY:native.y-(q.y-local.y)};
      },apply(v){
        if(v.PosX!==undefined)actor.position.set(origin.x+v.PosX-native.x,origin.y-(v.PosY-native.y));
        if(v.Scale!==undefined)actor.scale.set(scale.x*v.Scale/baseScale,scale.y*v.Scale/baseScale);
        if(v.Rotation!==undefined)actor.rotation=rotation-(v.Rotation-(values.Rotation||0))*Math.PI/180;
      },restore(){actor.position.copyFrom(origin);actor.scale.copyFrom(scale);actor.rotation=rotation;}};
    }
    const type=values.CameraType,x=values.CameraX||0,y=values.CameraY||0,value=values.CameraValue||0;
    const pose=scene.cameraEditPose(index,x,y,value);
    if(!pose)return;
    const {base,target}=pose;
    const sx=base.scaleX||1,sy=base.scaleY||1,stageScale=scene.root.scale.x||1;
    return {id,start,grip,center,bounds,calculate(p,ratio,angle):Values{
      if(grip==='rotate')return {CameraX:x-angle*18/Math.PI};
      if(grip==='scale')return type===21?{CameraValue:target.scaleX*ratio}:{CameraX:target.scaleX*ratio,CameraY:target.scaleY*ratio};
      const dx=(p.x-start.x)/stageScale,dy=(start.y-p.y)/stageScale;
      if(type===18)return {CameraX:x+dx,CameraY:y+dy};
      if(type===16||type===17)return {CameraX:x+dx/(382*sx),CameraY:y-dy/(121*sy)};
      if(type===1||type===2)return {CameraY:(y||1)+dy/(121*sy)*(type===1?1:-1)};
      if(type===3||type===4)return {CameraX:(x||1)+dx/(382*sx)*(type===3?1:-1)};
      const zoom=target.scaleX||1;
      return {CameraX:-(target.x+dx)/(382*zoom),CameraY:-(target.y+dy)/(121*zoom)};
    },apply(v){
      const newPose=scene.cameraEditPose(index,v.CameraX??x,v.CameraY??y,v.CameraValue??value);
      if(newPose)scene.showCameraEditPose(newPose.target);
    },restore(){scene.showCameraEditPose();}};
  }
  const eat=(e:PointerEvent)=>{e.preventDefault();e.stopImmediatePropagation();};
  canvas.addEventListener('pointerdown',e=>{
    if(e.button!==0||gesture||!valid())return;
    draw();const p=pos(e);
    const hit=grips.find(g=>Math.hypot(p.x-g.x,p.y-g.y)<=12);
    if(!hit)return;
    gesture=begin(hit.kind,p,e.pointerId);
    if(gesture){eat(e);canvas.setPointerCapture(e.pointerId);}
  },true);
  canvas.addEventListener('pointermove',e=>{
    const g=gesture;if(!g||g.id!==e.pointerId)return;
    eat(e);const p=pos(e);
    if(!g.result&&Math.hypot(p.x-g.start.x,p.y-g.start.y)<2)return;
    const a=g.center,dx=g.start.x-a.x,dy=g.start.y-a.y;
    const ratio=clamp(Math.hypot(p.x-a.x,p.y-a.y)/Math.max(1,Math.hypot(dx,dy)),.02,50);
    const angle=Math.atan2(p.y-a.y,p.x-a.x)-Math.atan2(dy,dx);
    g.result=g.calculate(p,ratio,Math.atan2(Math.sin(angle),Math.cos(angle)));g.apply(g.result);
  },true);
  canvas.addEventListener('pointerup',e=>{
    if(gesture?.id!==e.pointerId)return;
    eat(e);const values=gesture.result,token=selection?.token;cancel();
    if(values&&token!==undefined)commit(token,values);
  },true);
  canvas.addEventListener('pointercancel',e=>{if(gesture?.id===e.pointerId){eat(e);cancel();}},true);
  canvas.addEventListener('lostpointercapture',e=>{if(gesture?.id===e.pointerId)cancel();});
  window.addEventListener('blur',cancel);
  window.addEventListener('keydown',e=>{if(gesture&&e.key==='Escape')cancel();});
  return {set(value:Selection|null){cancel();selection=value;geometry='';draw();},
    enable(value:boolean){if(active!==value){active=value;cancel();}},draw};
}
