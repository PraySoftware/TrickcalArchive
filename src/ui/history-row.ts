export interface HistoryRow {
  uid:number;
  text:string;
  sender?:string;
  voice?:string;
  canSeek?:boolean;
  isMind?:boolean;
  /** UICustomExtensions.SetSprite receives the resolved UnitInfo/Skin portrait. */
  portrait?:{sprite:string;silhouette:boolean};
  identityColor?:{r:number;g:number;b:number;a:number};
  sameSender?:boolean;
}
interface IdentityView {
  setActive(path:string,active:boolean):void;
  setSprite(path:string,sprite:string):Promise<void>;
  setGraphicModulation(path:string,rgba:{r:number;g:number;b:number;a:number}):boolean;
  setGraphicColor(path:string,rgba:{r:number;g:number;b:number;a:number}):boolean;
}
/** DialogueLogSlot.UpdateDefaultUI gates name and icon separately. */
export async function applyHistoryIdentity(view:IdentityView,root:string,row:HistoryRow):Promise<void>{
  view.setActive(root+'/CharName',!row.sameSender&&Boolean(row.sender));
  const showIcon=!row.sameSender&&Boolean(row.portrait);
  view.setActive(root+'/CharIcon',showIcon);
  if(row.identityColor){
    view.setGraphicColor(root+'/CharName',row.identityColor);
    view.setGraphicColor(root+'/CharIcon/HeroIconBg',row.identityColor);
  }
  if(!showIcon)return;
  const path=root+'/CharIcon/Icon',portrait=row.portrait!;
  await view.setSprite(path,portrait.sprite);
  const value=portrait.silhouette?0:1;
  view.setGraphicModulation(path,{r:value,g:value,b:value,a:1});
}

/** DialogueLogSlot keeps its own TMP preset; Hidden changes the source Sprite and face color. */
export async function applyHistoryContent(
 view:Pick<IdentityView,'setSprite'>&{setTextColor(path:string,color:{r:number;g:number;b:number;a:number}):void},
 root:string,bodyPath:string,row:HistoryRow,
):Promise<void>{
 if(!row.isMind)return;
 await view.setSprite(root+'/TextBox/Base','Dialogue_TextBox_Behind');
 view.setTextColor(bodyPath,{r:237/255,g:139/255,b:252/255,a:1});
}
