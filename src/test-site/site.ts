import './site.css';
import {textLanguages,voiceLanguages,LanguageSettings,LANGUAGE_STORAGE_KEY,type LanguagePreferences} from '../engine/languages.ts';
import {browserPreferences,selectPlayback,playerURL,storyDirectoryEpisodes,type SiteCatalog,type SiteEpisode} from './model.ts';
const root=document.querySelector<HTMLDivElement>('#site')!,base=import.meta.env.BASE_URL;
let catalog:SiteCatalog|undefined,frame:HTMLIFrameElement|undefined,lastFocus:HTMLElement|undefined;
const copy={
 'zh-CN':{title:'剧情目录',search:'搜索剧情或 UID',all:'全部分类',back:'返回目录',full:'全屏',empty:'没有符合条件的剧情',loading:'正在读取已检查的剧情…',ui:'界面',story:'剧情',voice:'语音',fail:'无法读取剧情目录，请检查部署资源。',retry:'重试'},
 'zh-TW':{title:'劇情目錄',search:'搜尋劇情或 UID',all:'全部分類',back:'返回目錄',full:'全螢幕',empty:'沒有符合條件的劇情',loading:'正在讀取已檢查的劇情…',ui:'介面',story:'劇情',voice:'語音',fail:'無法讀取劇情目錄，請檢查部署資源。',retry:'重試'},
 en:{title:'Story archive',search:'Search stories or UID',all:'All categories',back:'Back to stories',full:'Fullscreen',empty:'No matching stories',loading:'Loading checked stories…',ui:'Interface',story:'Story',voice:'Voice',fail:'Could not load the story catalog. Check the deployed resource pack.',retry:'Retry'},
 ja:{title:'ストーリー一覧',search:'タイトル・UIDを検索',all:'すべて',back:'一覧に戻る',full:'全画面',empty:'該当するストーリーはありません',loading:'確認済みストーリーを読み込み中…',ui:'表示',story:'本文',voice:'音声',fail:'一覧を読み込めません。配信データを確認してください。',retry:'再試行'},
};
let prefs:LanguagePreferences;try{const stored=localStorage.getItem(LANGUAGE_STORAGE_KEY);prefs=stored?new LanguageSettings(stored).value:browserPreferences(navigator.languages)}catch{prefs=browserPreferences(navigator.languages)}
const node=<K extends keyof HTMLElementTagNameMap>(tag:K,text?:string)=>{const e=document.createElement(tag);if(text)e.textContent=text;return e};
const directory=node('main'),playerHost=node('section');playerHost.className='replay-host';playerHost.hidden=true;root.append(directory,playerHost);
const heading=node('h1'),status=node('p'),search=node('input'),category=node('select'),list=node('div');list.className='story-list';status.setAttribute('role','status');search.type='search';
const top=node('header'),filters=node('div');filters.className='filters';const languageBar=node('div');languageBar.className='languages';
const selectors:HTMLSelectElement[]=[];
for(const kind of ['ui','story','voice'] as const){const label=node('label'),span=node('span'),select=node('select');label.append(span,select);select.dataset.kind=kind;
 for(const v of kind==='voice'?voiceLanguages:textLanguages){const o=node('option',v.label);o.value=v.value;select.append(o)}select.value=prefs[kind];
 select.addEventListener('change',()=>{prefs={...prefs,[kind]:select.value};try{localStorage.setItem(LANGUAGE_STORAGE_KEY,JSON.stringify(prefs))}catch{}render()});selectors.push(select);languageBar.append(label)}
filters.append(search,category);top.append(heading,languageBar);const foot=node('footer','开发者：祈愈工造 Pray Software · 游戏版权：EPID Games');directory.append(top,filters,status,list,foot);
search.addEventListener('input',renderList);category.addEventListener('change',renderList);
function render(){const c=copy[prefs.ui];document.documentElement.lang=prefs.ui;heading.textContent=c.title;search.placeholder=c.search;search.setAttribute('aria-label',c.search);category.setAttribute('aria-label',c.all);
 for(const s of selectors){s.value=prefs[s.dataset.kind as keyof LanguagePreferences];s.previousElementSibling!.textContent=c[s.dataset.kind as 'ui'|'story'|'voice'];}
 const selected=category.value;category.replaceChildren();const all=node('option',c.all);all.value='';category.append(all);
 for(const [id,name] of new Map(catalog?.episodes.map(e=>[e.category,e.categoryTitle])??[])){const o=node('option',name);o.value=String(id);category.append(o)}category.value=selected;renderList()}
function renderList(){const c=copy[prefs.ui];list.replaceChildren();if(!catalog){status.textContent=c.loading;return}
 const query=search.value.trim().toLocaleLowerCase(),rows=catalog.episodes.filter(e=>(!category.value||String(e.category)===category.value)&&(!query||[e.title,e.chapterTitle,e.uid,e.titles?.[prefs.ui]].join(' ').toLocaleLowerCase().includes(query)));
 status.textContent=rows.length?`${rows.length} / ${catalog.episodes.length}`:c.empty;
 const groups=new Map<number,SiteEpisode[]>();for(const e of rows){const group=groups.get(e.category)??[];group.push(e);groups.set(e.category,group)}
 for(const group of groups.values()){const section=node('section');section.append(node('h2',group[0].categoryTitle));const grid=node('div');grid.className='story-grid';
 for(const e of group){const card=node('a');card.className='story-card';card.href=base+'?episode='+e.uid;card.append(node('strong',e.titles?.[prefs.ui]??e.title),node('span',e.chapterTitle),node('small',String(e.uid)));
 card.addEventListener('click',event=>{if(event.button||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;event.preventDefault();lastFocus=card;history.pushState({},'',card.href);showReplay(e,true)});grid.append(card)}section.append(grid);list.append(section)}
}
function showReplay(e:SiteEpisode,fullscreen=false){const selected=selectPlayback(e,prefs),c=copy[prefs.ui];directory.hidden=true;playerHost.hidden=false;playerHost.replaceChildren();document.body.classList.add('playing');
 const bar=node('nav');bar.className='replay-toolbar';const back=node('a',c.back);back.href=base;back.addEventListener('click',event=>{event.preventDefault();history.pushState({},'',base);showDirectory()});const full=node('button',c.full);full.addEventListener('click',()=>void playerHost.requestFullscreen?.().catch(()=>{}));bar.append(back,full);
 frame=node('iframe');frame.title=e.titles?.[prefs.ui]??e.title;frame.allow='autoplay; fullscreen';frame.setAttribute('allowfullscreen','');frame.src=playerURL(base,e,selected);playerHost.append(frame,bar);back.focus();
 if(fullscreen)void playerHost.requestFullscreen?.().catch(()=>{});
}
function showDirectory(){frame?.remove();frame=undefined;playerHost.replaceChildren();playerHost.hidden=true;directory.hidden=false;document.body.classList.remove('playing');const exiting=document.fullscreenElement?document.exitFullscreen().catch(()=>{}):Promise.resolve();
 try{const saved=localStorage.getItem(LANGUAGE_STORAGE_KEY);if(saved)prefs=new LanguageSettings(saved).value}catch{}render();const href=lastFocus?.getAttribute('href');void exiting.then(()=>{if(href&&playerHost.hidden)[...list.querySelectorAll<HTMLAnchorElement>('.story-card')].find(a=>a.getAttribute('href')===href)?.focus();});}
function route(){const raw=new URLSearchParams(location.search).get('episode');if(raw){const e=catalog?.episodes.find(e=>String(e.uid)===raw);if(e)showReplay(e);else{showDirectory();status.textContent=copy[prefs.ui].empty}}else showDirectory()}
window.addEventListener('popstate',route);
async function load(){try{const response=await fetch(base+'data/test-catalog.json',{cache:'no-cache'});if(!response.ok)throw Error(String(response.status));const value=await response.json();if(value.version!==1||!Array.isArray(value.episodes)||!value.episodes.every((e:SiteEpisode)=>Number.isSafeInteger(e.uid)&&e.uid>0&&e.languages?.length))throw Error('Invalid catalog');catalog={...value,episodes:storyDirectoryEpisodes(value.episodes)};render();route()}catch(error){status.textContent=copy[prefs.ui].fail;const b=node('button',copy[prefs.ui].retry);b.onclick=()=>{b.remove();void load()};status.append(' ',b);console.error(error)}}
render();void load();
