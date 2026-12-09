import './compat.ts';
import {setAssetBase,assetURL} from './engine/asset-mount.ts';
setAssetBase(import.meta.env.BASE_URL);
import contract from '../resource-contract.json';
const required=contract.bootData;
async function boot(){
 try{const checks=await Promise.all(required.map(async name=>{const response=await fetch(assetURL('/data/'+name),{method:'HEAD'});return response.ok&&!response.headers.get('content-type')?.includes('text/html')}));
 if(checks.some(value=>!value))throw Error('未找到本地游戏资源包。');
 await import('./main.ts');
 }catch(error){
 const host=document.getElementById('app')!;host.replaceChildren();
 const box=document.createElement('main');box.style.cssText='max-width:760px;margin:8vh auto;padding:32px;background:#fffdf0;border:5px solid #c3df9a;border-radius:24px;color:#354a29;font:17px/1.7 system-ui,sans-serif';
 const logo=document.createElement('img');logo.src=import.meta.env.BASE_URL+'ui/developer-logo.png';logo.alt='祈愈工造 Pray Software';logo.style.cssText='max-width:100%;width:460px';
 const heading=document.createElement('h1');heading.textContent='请先准备本地资源';
 const text=document.createElement('p');text.textContent='此分支仅发布播放器源码，不附带游戏剧情、骨骼、图集、音频或CG。';
 const command=document.createElement('pre');command.textContent='npm run assets:import -- <本地资源包目录>\nnpm run assets:check';command.style.cssText='white-space:pre-wrap;padding:16px;background:#edf4db;border-radius:12px';
 const message=document.createElement('p');message.textContent=String(error instanceof Error?error.message:error);
 const credit=document.createElement('p');credit.textContent='开发者：祈愈工造 Pray Software · 游戏版权：EPID Games';
 const about=document.createElement('a');about.href=import.meta.env.BASE_URL+'about.html';about.textContent='关于项目与资源说明';box.append(logo,heading,text,command,message,credit,about);host.append(box);
 }
}void boot();
