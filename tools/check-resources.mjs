import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const contract=JSON.parse(fs.readFileSync(path.join(root,'resource-contract.json'),'utf8'));
const argument=process.argv[2];const candidate=argument?path.resolve(argument):path.join(root,'public');
const pub=argument&&fs.existsSync(path.join(candidate,'public/data'))?path.join(candidate,'public'):candidate;const errors=[];
for(const relative of contract.requiredData){const file=path.join(pub,'data',relative);if(!fs.existsSync(file))errors.push(`Missing data/${relative}`);else try{JSON.parse(fs.readFileSync(file,'utf8'))}catch{errors.push(`Invalid JSON data/${relative}`)}}
if(errors.length){console.error(errors.join('\n')+'\nSee docs/RESOURCES.md; no game resources are distributed in Git.');process.exit(2)}
const isRecord=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
if(contract.project==='audio-player'){
 const library=JSON.parse(fs.readFileSync(path.join(pub,'data/library.json'),'utf8'));
 if(!Array.isArray(library.tracks)||!library.tracks.length)errors.push('library.tracks must contain at least one track');
 else {const ids=new Set();for(const track of library.tracks){if(!isRecord(track)||typeof track.id!=='string'||!track.id||ids.has(track.id)||typeof track.name!=='string'||typeof track.url!=='string'||!track.url||!Number.isFinite(track.duration)||track.duration<=0)errors.push('Track requires unique id, name, URL and positive duration');else ids.add(track.id)}if(!ids.has(library.defaultTrack))errors.push('library.defaultTrack must refer to a known track')}
 if(!Array.isArray(library.backgrounds)||!library.backgrounds.length)errors.push('library.backgrounds must contain at least one background');
 else for(const background of library.backgrounds)if(!isRecord(background)||typeof background.id!=='string'||typeof background.name!=='string'||typeof background.url!=='string'||typeof background.people!=='boolean')errors.push('Background requires id, name, URL and people flag');
 if(!isRecord(library.counts)||library.counts.tracks!==library.tracks?.length)errors.push('library.counts.tracks must match tracks.length');
}else{
 const manifest=JSON.parse(fs.readFileSync(path.join(pub,'data/manifest.json'),'utf8'));
 for(const key of ['ui','images','audio','actors','characters','fonts'])if(!isRecord(manifest[key]))errors.push(`manifest.${key} must be a dictionary`);
 for(const key of ['regularUrl','cjkUrl','japaneseUrl'])if(typeof manifest.fonts?.[key]!=='string'||!manifest.fonts[key])errors.push(`manifest.fonts.${key} is required`);
 const catalog=JSON.parse(fs.readFileSync(path.join(pub,'data/catalog.json'),'utf8'));let defaultExists=false;
 if(!Array.isArray(catalog.chapters)||!catalog.chapters.length)errors.push('catalog.chapters must not be empty');
 else for(const chapter of catalog.chapters){
  if(!Number.isSafeInteger(chapter?.uid)||chapter.uid<=0||!Array.isArray(chapter.episodes)||!chapter.episodes.length){errors.push('Catalog chapter requires UID and episodes');continue}
  const file=path.join(pub,'data/chapters',chapter.uid+'.json');if(!fs.existsSync(file)){errors.push(`Missing data/chapters/${chapter.uid}.json`);continue}
  let data;try{data=JSON.parse(fs.readFileSync(file,'utf8'))}catch{errors.push(`Invalid chapter JSON ${chapter.uid}`);continue}
  if(data.ChapterUid!==chapter.uid||!isRecord(data.episodes)){errors.push(`Chapter identity/episodes differ: ${chapter.uid}`);continue}
  for(const episode of chapter.episodes){
   if(episode.uid===101001001)defaultExists=true;
   const body=data.episodes[String(episode.uid)];if(!Number.isSafeInteger(episode.uid)||!isRecord(body?.events)||!Object.keys(body.events).length||!isRecord(body.characters)){errors.push(`Missing episode body ${episode.uid}`);continue}
   for(const [id,event] of Object.entries(body.events))if(!isRecord(event)||String(event.Uid)!==id||event.EpisodeUid!==episode.uid)errors.push(`Event/episode identity differs: ${id}`);
  }
 }
 if(!defaultExists&&!errors.length)console.warn('Default episode101001001 is absent; launch with ?episode=<a prepared episode UID>.');
}
function visit(value){if(typeof value==='string'&&/^\/(?:data|media|assets)\//.test(value)&&/\.[a-z0-9]+(?:[?#].*)?$/i.test(value)){
 const name=decodeURIComponent(value.split(/[?#]/)[0]),file=path.resolve(pub,'.'+name);if(!file.startsWith(path.resolve(pub)+path.sep)||!fs.existsSync(file))errors.push(`Missing referenced file ${value}`);
}else if(Array.isArray(value))for(const child of value)visit(child);else if(value&&typeof value==='object')for(const child of Object.values(value))visit(child)}
function scan(directory){if(!fs.existsSync(directory))return;for(const entry of fs.readdirSync(directory,{withFileTypes:true})){if(entry.isSymbolicLink()){errors.push(`Resource symlink is not supported: ${entry.name}`);continue}const file=path.join(directory,entry.name);if(entry.isDirectory())scan(file);else if(file.endsWith('.json'))try{visit(JSON.parse(fs.readFileSync(file,'utf8')))}catch(error){errors.push(`Resource scan failed ${path.relative(pub,file)}: ${error.message}`)}else if(file.endsWith('.atlas'))for(const line of fs.readFileSync(file,'utf8').split(/\r?\n/)){if(/\.(?:png|jpe?g)$/i.test(line.trim())&&!fs.existsSync(path.join(directory,line.trim())))errors.push(`Missing atlas page ${path.relative(pub,file)}: ${line.trim()}`)}}}
for(const folder of contract.resourceRoots)scan(path.join(pub,folder));
if(errors.length){console.error([...new Set(errors)].join('\n'));process.exit(1)}console.log(`PASS: ${contract.project} local resource files and referenced URLs exist. This is a structural check, not a visual-fidelity assertion.`);
