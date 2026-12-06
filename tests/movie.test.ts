import test from 'node:test';
import assert from 'node:assert/strict';
import {DialogueMovie,type MoviePort} from '../src/render/movie.ts';
class Video extends EventTarget implements MoviePort {
 src='';currentTime=9;duration=3;volume=1;loop=true;preload='';playsInline=false;paused=true;loads=0;plays=0;
 blocked=false;
 play(){this.plays++;if(this.blocked)return Promise.reject(Object.assign(new Error('blocked'),{name:'NotAllowedError'}));this.paused=false;return Promise.resolve();}
 pause(){this.paused=true;}load(){this.loads++;}removeAttribute(name:string){if(name==='src')this.src='';}
}
const flush=()=>new Promise<void>(resolve=>queueMicrotask(resolve));
function fixture(){
 const videos:Video[]=[],transitions:number[]=[],completed:number[]=[],errors:unknown[]=[],frames:(MoviePort|null)[]=[];
 const movie=new DialogueMovie({createVideo:()=>{const video=new Video();videos.push(video);return video;},transition:async t=>{transitions.push(t);},onComplete:e=>completed.push(e),onError:e=>errors.push(e),onVideo:v=>frames.push(v)});
 return {movie,videos,transitions,completed,errors,frames,start:(key='Preview',epoch=1)=>movie.start({key,url:'/movie/'+key+'.mp4',epoch,sender:10})};
}
test('native movie enters with transitions4/3 and waits full clip duration from playback rather than browser ended',async()=>{
 const f=fixture();await f.start();assert.deepEqual(f.transitions,[4,3]);const video=f.videos[0];
 assert.equal(video.loop,false);assert.equal(video.currentTime,0);assert.equal(f.movie.isEndEffect,false);
 f.movie.tick(20);assert.equal(f.completed.length,0);video.dispatchEvent(new Event('playing'));
 video.dispatchEvent(new Event('ended'));f.movie.tick(2.999);assert.equal(f.completed.length,0);
 f.movie.tick(.001);await flush();assert.deepEqual(f.transitions,[4,3,4]);assert.deepEqual(f.completed,[1]);
 assert.equal(f.movie.isEndEffect,true);assert.equal(video.paused,true);assert.equal(video.src,'');
});
test('native Complete does not skip a movie; skip requires a current confirmation token',async()=>{
 const f=fixture();await f.start();f.movie.complete();assert.equal(f.movie.isEndEffect,false);
 const cancelled=f.movie.requestSkip();assert.notEqual(cancelled,null);f.movie.resolveSkip(cancelled!,false);assert.equal(f.completed.length,0);
 const confirmed=f.movie.requestSkip();assert.notEqual(confirmed,null);f.movie.resolveSkip(confirmed!,true);await flush();assert.deepEqual(f.completed,[1]);
 f.movie.resolveSkip(confirmed!,true);await flush();assert.deepEqual(f.completed,[1]);
});
test('clear releases the media source and ignores late playback, errors, confirmations and transition work',async()=>{
 const f=fixture();await f.start();const video=f.videos[0],token=f.movie.requestSkip()!;f.movie.clear();
 assert.equal(video.src,'');assert.equal(video.paused,true);assert.equal(f.movie.phase,'idle');
 video.dispatchEvent(new Event('playing'));video.dispatchEvent(new Event('error'));f.movie.resolveSkip(token,true);f.movie.tick(100);await flush();
 assert.deepEqual(f.completed,[]);assert.deepEqual(f.errors,[]);
 let release!:()=>void;const waiting=new DialogueMovie({createVideo:()=>{throw Error('stale create');},transition:()=>new Promise<void>(r=>release=r)});
 const task=waiting.start({key:'a',url:'/a',epoch:1});waiting.clear();release();await task;assert.equal(waiting.phase,'idle');
});
test('same CGType8 resource and Sender keeps playback, while a discontinuous seek restarts it',async()=>{
 const f=fixture();await f.start();const first=f.videos[0];first.dispatchEvent(new Event('playing'));f.movie.tick(1);
 await f.start('Preview',2);assert.equal(f.videos.length,1);assert.equal(first.paused,false);f.movie.tick(2);await flush();assert.deepEqual(f.completed,[2]);
 await f.movie.start({key:'Preview',url:'/movie/Preview.mp4',epoch:3,sender:10,discontinuous:true});assert.equal(f.videos.length,2);
});
test('media failure stays blocked with a diagnostic and never pretends the movie completed',async()=>{
 const f=fixture();await f.start();f.videos[0].dispatchEvent(new Event('error'));f.movie.tick(100);await flush();
 assert.equal(f.movie.phase,'error');assert.equal(f.movie.isEndEffect,false);assert.equal(f.errors.length,1);assert.deepEqual(f.completed,[]);
});
test('autoplay rejection can be resumed by user input, and pause preserves native wait and video state',async()=>{
 const video=new Video();video.blocked=true;const completed:number[]=[];
 const movie=new DialogueMovie({createVideo:()=>video,onComplete:e=>completed.push(e)});
 await movie.start({key:'a',url:'/a',epoch:7});await flush();assert.equal(movie.phase,'blocked');movie.tick(10);assert.deepEqual(completed,[]);
 video.blocked=false;await movie.resume();video.dispatchEvent(new Event('playing'));movie.tick(1);movie.setPaused(true);movie.tick(10);assert.equal(video.paused,true);
 movie.setVolume(.3);assert.equal(video.volume,.3);movie.setUIVisible(false);assert.equal(movie.uiVisible,false);
 movie.setPaused(false);await flush();movie.tick(2);await flush();assert.deepEqual(completed,[7]);
});
