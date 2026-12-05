export interface EpisodeCardModel {
  title:string;
  /** StoryClientExtensions.GetDisplayEpisodeOrder; ordinary episodes use EpisodeOrder. */
  number:number;
  /** Explicit native ForceOpenedNoReward policy; account state is not inferred. */
  forceOpenedNoReward?:boolean;
  /** Explicit offline display policy, separate from the native Inkle-only force condition. */
  displayState?:'opened-no-reward';
  anotherStory?:boolean;
}
interface EpisodeCardView {
  setActive(path:string,active:boolean):void;
  setText(path:string,text:string):void;
  setSprite(path:string,sprite:string):Promise<void>;
}
export function episodeNumberSprites(number:number){
  if(!Number.isInteger(number)||number<0||number>99)throw Error('EpisodeSlot requires a source display number from 0 to 99');
  return [...String(number)].map((digit,index)=>({index,base:`Story_NumberFont_Base_${digit}`,white:`Story_NumberFont_White_${digit}`}));
}
/** The source popup embeds EpisodeSlot at scale1, disables its animator and click action. */
export async function applyEpisodeCard(view:EpisodeCardView,root:string,model:EpisodeCardModel){
  const digits=episodeNumberSprites(model.number);
  view.setText(root+'/Axis/Text_Name',model.title);
  for(let index=0;index<2;index++){
    const path=root+'/Axis/NumberLayout/Number_Base'+index,digit=digits[index];
    view.setActive(path,!!digit);
    if(digit)await Promise.all([view.setSprite(path,digit.base),view.setSprite(path+'/Number_White',digit.white)]);
  }
  // UpdateDefaultUI always hides these objects before its data-dependent branches.
  view.setActive(root+'/Axis',true);
  view.setActive(root+'/Axis_Question',false);
  view.setActive(root+'/Axis/Battle',false);
  view.setActive(root+'/Axis/Promotion',false);
  view.setActive(root+'/Axis/AnotherStory',model.anotherStory===true);
  if(model.forceOpenedNoReward||model.displayState==='opened-no-reward'){
    for(const child of ['Reward','New','Lock','Unlock'])view.setActive(root+'/Axis/'+child,false);
  }
}
