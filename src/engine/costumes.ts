import type {ActorAsset} from '../actors/ActorLayer.ts';
import type {UISprite} from '../ui/prefab.ts';
import type {TextLanguage,VoiceLanguage} from './languages.ts';
import type {ReactionRow} from './interactions.ts';

export interface Costume {
 uid:number;skinKey:string;isDefault:boolean;actor:ActorAsset;spineSkin:string;portrait:string;
 names:Record<TextLanguage,string>;descriptions:Record<TextLanguage,string>;
 reactions:ReactionRow[];audio:Record<VoiceLanguage,Record<string,string>>;
 effects?:{name:string;bone:string;front:boolean;url:string}[];
}
export interface CostumeCatalog {unitUid:number;names:Record<TextLanguage,string>;outfits:Costume[];ui:Record<string,UISprite>}
export function sourceSpineSkin(frame:Record<string,unknown>,slot:number):string|undefined{
 const value=(v:unknown)=>Array.isArray(v)&&typeof v[slot]==='string'&&v[slot]?v[slot] as string:undefined;
 return value(frame.Skins)??value(frame.SkinKeys)??([6,7].includes(Array.isArray(frame.CharacterTypes)?Number(frame.CharacterTypes[slot]):0)?undefined:'Normal');
}
/** Session preferences are separate from authored character frames and are keyed by unit, not slot. */
export class CostumeSettings {
 enabled=false;
 private catalogs=new Map<number,CostumeCatalog>();
 private pending=new Map<number,Promise<CostumeCatalog>>();
 private choices=new Map<number,number>();
 private revision=0;
 private read:(uid:number)=>Promise<CostumeCatalog>;
 constructor(read:(uid:number)=>Promise<CostumeCatalog>){this.read=read;}
 async current(ids:readonly number[]):Promise<CostumeCatalog[]>{
  return Promise.all([...new Set(ids.filter(id=>Number.isInteger(id)&&id>0))].map(uid=>{
   let promise=this.pending.get(uid);
   if(!promise){
    promise=this.read(uid).then(catalog=>{if(catalog.unitUid!==uid)throw Error('Costume catalog identity differs: '+uid);this.catalogs.set(uid,catalog);return catalog;});
    this.pending.set(uid,promise);void promise.catch(()=>{if(this.pending.get(uid)===promise)this.pending.delete(uid);});
   }
   return promise;
  }));
 }
 selected(uid:number):Costume|undefined {
  return this.enabled?this.catalogs.get(uid)?.outfits.find(o=>o.uid===this.choices.get(uid)):undefined;
 }
 selections():Record<string,number>{return this.enabled?Object.fromEntries(this.choices):{};}
 cancel(){this.revision++;}
 async choose(unitUid:number,skinUid:number,present:()=>readonly number[],prepare:(costume:Costume)=>Promise<void>):Promise<boolean>{
  const revision=++this.revision;
  if(!present().includes(unitUid))throw Error('Costume character is no longer present');
  const outfit=skinUid?this.catalogs.get(unitUid)?.outfits.find(o=>o.uid===skinUid):undefined;
  if(skinUid&&!outfit)throw Error('Costume unavailable for character '+unitUid+': '+skinUid);
  if(outfit)await prepare(outfit);
  if(revision!==this.revision||!present().includes(unitUid))return false;
  if(outfit){this.choices.set(unitUid,skinUid);this.enabled=true;}else this.choices.delete(unitUid);
  return true;
 }
}
const copy={
 'zh-CN':{tab:'便装',follow:'跟随剧情',equipped:'穿着中',empty:'当前没有可更换便装的人物',loading:'正在加载便装…',error:'便装加载失败，请重新选择重试。',hint:'只显示当前出场人物；选择后显示对应便装。'},
 'zh-TW':{tab:'便裝',follow:'跟隨劇情',equipped:'穿著中',empty:'目前沒有可更換便裝的人物',loading:'正在載入便裝…',error:'便裝載入失敗，請重新選擇重試。',hint:'僅顯示目前登場人物；選擇後顯示對應便裝。'},
 en:{tab:'Outfits',follow:'Follow story',equipped:'Wearing',empty:'No outfits available for the current cast',loading:'Loading outfit…',error:'Could not load the outfit. Select it again to retry.',hint:'Only the current cast is shown. Select an outfit to wear it.'},
 ja:{tab:'衣装',follow:'物語に合わせる',equipped:'着用中',empty:'現在登場中のキャラクターに変更できる衣装はありません',loading:'衣装を読み込み中…',error:'衣装の読み込みに失敗しました。もう一度選択してください。',hint:'現在登場中のキャラクターのみ表示します。衣装を選ぶと着替えます。'},
};
export const costumeCopy=(locale:TextLanguage)=>copy[locale];
/** Special CG/story UIDs have empty placeholder catalogs and no costume UI name. */
export function usableCostumeCatalogs<T extends {outfits:readonly unknown[]}>(catalogs:readonly T[]):T[]{return catalogs.filter(c=>c.outfits.length>0);}
