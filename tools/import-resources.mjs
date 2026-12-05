import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const argument=process.argv[2];if(!argument||argument==='--help'){console.log('Usage: npm run assets:import -- <prepared-pack-directory>\nCopies private data/media/assets into ignored local directories; no extraction or download. See docs/RESOURCES.md.');process.exit(argument?0:2)}
const pack=fs.realpathSync(path.resolve(argument));const publicPack=fs.existsSync(path.join(pack,'public/data'))?path.join(pack,'public'):pack;
const targetRoot=path.resolve(root,'public');if(publicPack===targetRoot||publicPack.startsWith(targetRoot+path.sep)||targetRoot.startsWith(publicPack+path.sep))throw Error('Resource source and destination must be separate directories');
const contract=JSON.parse(fs.readFileSync(path.join(root,'resource-contract.json'),'utf8'));
for(const file of contract.requiredData)if(!fs.existsSync(path.join(publicPack,'data',file)))throw Error(`Prepared pack is incomplete: data/${file}`);
let count=0;
function copy(from,to){if(fs.existsSync(to)&&fs.lstatSync(to).isSymbolicLink())throw Error(`Resource destination must not be a symlink: ${to}`);const stat=fs.lstatSync(from);if(stat.isSymbolicLink())throw Error(`Resource packs must not contain symlinks: ${from}`);if(stat.isDirectory()){fs.mkdirSync(to,{recursive:true});for(const child of fs.readdirSync(from))copy(path.join(from,child),path.join(to,child))}else if(stat.isFile()){fs.mkdirSync(path.dirname(to),{recursive:true});fs.copyFileSync(from,to);count++}}
for(const folder of contract.resourceRoots){const from=path.join(publicPack,folder);if(fs.existsSync(from))copy(from,path.join(targetRoot,folder))}
const evidence=path.join(pack,'evidence');if(fs.existsSync(evidence))copy(evidence,path.join(root,'docs/evidence'));
console.log(`Imported ${count} local resource files. Generated directories are ignored by Git. Run npm run assets:check before starting.`);
