import {resolveRect,type RectTransform} from './layout.ts';
import {gridCells,type GridConfig} from './runtime-layout.ts';
/** Visible source sound groups in PopupDialogueSetting (BasicVolume is hidden by the native caller). */
export const soundVolumeControls=[
  {key:'master',path:'MasterVolume/Grid/Sound'},
  {key:'bgm',path:'StoryVolume/Grid/BGM'},
  {key:'voice',path:'StoryVolume/Grid/Voice'},
  {key:'sfx',path:'StoryVolume/Grid/SFX'},
  {key:'video',path:'VideoVolume/Grid/Sound'},
] as const;
export type SoundVolumeKey=typeof soundVolumeControls[number]['key'];
/** PopupDialogueSetting.StartPreview: alternating source samples, then change delay. */
export class SettingsPreview {
  private index=0;
  private elapsed=0;
  private characterDelay=.03;
  private changeDelay=1;
  private samples:string[];
  constructor(samples:readonly string[],speed=1,changeDelay=1){
    this.samples=samples.filter(Boolean);this.restart(speed,changeDelay);
  }
  restart(speed=1,changeDelay=1){
    this.index=0;this.elapsed=0;
    this.characterDelay=.03/(Number.isFinite(speed)&&speed>0?speed:1);
    this.changeDelay=Number.isFinite(changeDelay)?Math.max(0,changeDelay):1;
  }
  tick(dt:number){
    if(!Number.isFinite(dt)||dt<0||!this.samples.length)return;
    this.elapsed+=dt;
    const cycle=this.samples.reduce((sum,s)=>sum+[...s].length*this.characterDelay+this.changeDelay,0);
    if(cycle>0&&this.elapsed>cycle)this.elapsed%=cycle;
    for(let i=0;i<this.samples.length;i++){
      const duration=[...this.samples[this.index]].length*this.characterDelay+this.changeDelay;
      if(this.elapsed+1e-10<duration)break;
      this.elapsed=Math.max(0,this.elapsed-duration);this.index=(this.index+1)%this.samples.length;
    }
  }
  snapshot(){const text=this.samples[this.index]??'';return{text,visible:Math.min([...text].length,Math.floor((this.elapsed+1e-10)/this.characterDelay)),index:this.index};}
}
export function branchCells(layout:{nodes:{path:string;transform:RectTransform}[];components?:{path:string;className?:string;data:Record<string,any>}[]},width:number,height:number,count:number){
  const path='WindowDialogue/Branch/BranchList',node=layout.nodes.find(n=>n.path===path);
  const grid=layout.components?.find(c=>c.path===path&&c.className==='GridLayoutGroup')?.data;
  if(!node||!grid)throw Error('Source BranchList GridLayoutGroup missing');
  const rect=resolveRect(node.transform,width,height);
  return gridCells(count,rect.width,rect.height,grid as GridConfig).map(cell=>({...cell,x:rect.x+cell.x,y:rect.y+cell.y}));
}
export function scrollOffset(
  value: number,
  contentHeight: number,
  viewportHeight: number,
): number {
  if (![value, contentHeight, viewportHeight].every(Number.isFinite)) return 0;
  return (
    Math.min(
      0,
      Math.max(-Math.max(0, contentHeight - viewportHeight), value),
    ) || 0
  );
}
export function popupKey(name: string): string {
  return (
    (
      {
        history: "popupdialoguelog",
        settings: "popupdialoguesetting",
        skip: "popupdialogueskip",
        end: "popupdialogueend",
        next: "popupdialoguenext",
        choices: "dialoguebranchslotnormal",
      } as Record<string, string>
    )[name] ?? name
  );
}

/** Runtime text assignments from PopupDialogueSkip/End/Next.UpdateUI (1.7.0). */
export function popupStoryTexts(key:string,root:string,model:{
  title?:string;episodeTitle?:string;episodeLabel?:string;chapterNumber?:string;
  chapterTitle?:string;chapterLabel?:string;summary?:string;hasNext?:boolean;
}):Record<string,string>{
  if(key==='popupdialogueskip')return {
    [root+'/HeaderGroup/PopupName']:model.title??'跳过剧情',
    [root+'/ContentsGroup/Info/Text']:'是否要跳过这段剧情？',
    [root+'/ContentsGroup/EpisodeInfo/EpisodeName/Text']:model.episodeTitle??'',
    [root+'/ContentsGroup/EpisodeInfo/Number']:model.episodeLabel??model.chapterNumber??'',
    [root+'/ContentsGroup/Scroll View/Viewport/Content/Text']:model.summary??'',
    [root+'/ButtonGroup/CancelButton/Text']:'取消',
    [root+'/ButtonGroup/SkipButton/Text']:'跳过',
  };
  if(key==='popupdialogueend'||key==='popupdialoguenext')return {
    [root+'/HeaderGroup/PopupName']:model.title??'剧情播放结束',
    // StringBind supplies the exact per-window source prompt, not Episode.Summary.
    [root+'/ContentsGroup/Info/Text']:'',
    [root+'/ContentsGroup/ChapterInfo/Name']:model.chapterTitle??model.episodeTitle??'',
    [root+'/ContentsGroup/ChapterInfo/Number']:model.chapterLabel??model.chapterNumber??'',
    [root+'/ButtonGroup/AcceptBtn/Text']:model.hasNext?'下一篇':'重新播放',
    [root+'/ButtonGroup/CancelBtn/Text']:'关闭',
    [root+'/ButtonGroup/StayBtn/Text']:'重新播放',
  };
  return {};
}
