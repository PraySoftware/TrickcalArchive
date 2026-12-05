import {Application,Assets} from 'pixi.js';
import {Spine} from '@esotericsoftware/spine-pixi';
const app=new Application({width:16,height:16,backgroundAlpha:0});document.body.append(app.view as HTMLCanvasElement);app.stop();
Object.assign(window,{trickcalAssetProbe:{async inspect(asset:{skeletonUrl:string;atlasUrl:string}){
 await Assets.load([asset.skeletonUrl,asset.atlasUrl]);const s=Spine.from(asset.skeletonUrl,asset.atlasUrl,{autoUpdate:false});
 const result={skins:s.skeleton.data.skins.map(v=>v.name),animations:s.skeleton.data.animations.map(v=>v.name),bones:s.skeleton.data.bones.map(v=>v.name)};s.destroy({children:true});await Assets.unload([asset.skeletonUrl,asset.atlasUrl]);return result;
}}});
