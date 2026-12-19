import {defineConfig} from 'vite';
import {resolve,sep} from 'node:path';
import {createReadStream,statSync,existsSync,readFileSync,writeFileSync} from 'node:fs';
export default defineConfig(()=>{
 const base=process.env.STORY_BASE_PATH??'/trickcal/';
 if(!base.startsWith('/')||base.startsWith('//')||!base.endsWith('/')||base.split('/').includes('..')||/[?#]/.test(base))throw Error('STORY_BASE_PATH must be an absolute mount path ending in /');
 const resources=process.env.TRICKCAL_RESOURCE_ROOT?resolve(process.env.TRICKCAL_RESOURCE_ROOT):undefined;
 const buildVersion=process.env.STORY_BUILD_VERSION||Date.now().toString(36);
 return {base,server:{host:'127.0.0.1',port:5194,strictPort:true},build:{rollupOptions:{input:{site:resolve('index.html'),player:resolve('player.html'),probe:resolve('asset-probe.html')}}},plugins:[{name:'stamp-service-worker',closeBundle(){
  const swPath=resolve('dist','sw.js');
  if(!existsSync(swPath))return;
  const source=readFileSync(swPath,'utf8').replaceAll('__BUILD_VERSION__',buildVersion).replaceAll('__BASE_PATH__',base);
  writeFileSync(swPath,source,'utf8');
 }},{name:'private-story-resources',configureServer(server){server.middlewares.use((req,res,next)=>{
  if(!resources||!req.url?.startsWith(base))return next();
  let rel:string;try{rel=decodeURIComponent(req.url.split('?')[0].slice(base.length))}catch{res.statusCode=400;res.end();return}
  if(!/^(data|media)\//.test(rel))return next();
  const path=resolve(resources,rel);if(!path.startsWith(resources+sep)||!existsSync(path)||!statSync(path).isFile()){res.statusCode=404;res.end('Resource not found');return}
  const ext=path.split('.').pop()??'';const mime:Record<string,string>={json:'application/json',png:'image/png',jpg:'image/jpeg',webp:'image/webp',wav:'audio/wav',ogg:'audio/ogg',mp3:'audio/mpeg',mp4:'video/mp4',webm:'video/webm',atlas:'text/plain',ttf:'font/ttf',otf:'font/otf',skel:'application/octet-stream'};
  res.setHeader('Content-Type',mime[ext]??'application/octet-stream');res.setHeader('Cache-Control',ext==='json'?'no-cache':'public,max-age=86400');res.setHeader('Content-Length',statSync(path).size);
  if(req.method==='HEAD'){res.end();return}createReadStream(path).on('error',()=>res.destroy()).pipe(res);
 })}}]};
});
