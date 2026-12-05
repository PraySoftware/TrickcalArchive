# 音乐回放器 API

此项目没有账号、上传或业务 REST 服务。资源通过同源静态 URL 读取，集成接口为 `window.audioPlayer` 和 TypeScript 源码模块。游戏音乐、骨骼、图集、CG及游戏表不在此仓库中。

开发者：祈愈工造 Pray Software。游戏版权：EPID Games。

## 浏览器入口

导入 [本地资源](RESOURCES.md) 后启动。`?track=<精确歌曲ID>` 选择初始曲目；仍需用户点击播放或按空格解锁浏览器音频。参数不是显示名或文件序号。

`window.audioPlayer` 在 library.json 成功读取后创建：

```ts
interface AudioPlayerHost {
  engine: AudioEngine;
  library: Library;
  // 启用人物时临时添加 actors、actorApp、spatialEditor、
  // gestureEvents、interactionEffects、characterSound 诊断对象
}
```

资源缺失时是独立准备页，不会创建假的播放器对象。人物诊断对象只在人物层挂载时存在，移除最后一个人物后销毁；不要把这些私有调试成员作为稳定SDK。

```js
while (!window.audioPlayer) await new Promise(requestAnimationFrame);
const {engine} = window.audioPlayer;
engine.setLoop('ab');
engine.setRange(10, 24.5);             // 秒
await engine.play();                 // 从用户手势中调用
console.log(engine.position());
```

## AudioEngine

源文件：[src/audio-engine.ts](../src/audio-engine.ts)。所有时间单位是**秒**，歌曲采样率是Hz，音量是线性0..1。一个独立宿主页面只创建一个引擎；它会设置 Tone 的全局上下文，不应在现有页面的引擎旁再建立第二套实例。

| 方法 | 返回／行为 |
|---|---|
| `subscribe(listener)` | 返回 unsubscribe；状态变更通知，不主动传参、不立即回调 |
| `snapshot()` | 当前 PlaybackState；作为只读状态使用 |
| `load(track, autoplay=false, repeatCount=null)` | `Promise<void>`；停止旧源、准备新buffer，忽略过期异步结果，重置本曲AB范围 |
| `play()` | `Promise<void>`；从用户手势解锁并开始／继续 |
| `pause()` / `toggle()` | 暂停、继续或切换 |
| `position()` | 音频时钟中的当前秒数，包含原生循环折返；不要用界面计时器累加 |
| `seek(seconds)` | 手动跳转；限制在当前曲目或AB范围 |
| `setLoop(mode)` | `off | track | ab` |
| `setRange(a,b)` | 规范化AB边界，限制在有效时长并保留至少一个采样点间隔 |
| `setRepeatCount(n)` | `null` 或整数1..9999，改变后从当前轮重新计预算 |
| `round()` | 当前第几轮（从1开始） |
| `setVolume(v)` | 0..1，自动限制范围 |
| `prefetch(track | undefined)` | 后台下载和解码下一首；不开始播放，undefined取消下一首目标 |
| `setEqualizer({enabled,gains})` | 10段±12dB参数；非法输入会规范化 |
| `frequencyResponse(size=128)` | 叠加滤波器的计算响应数组，单位dB；不含Limiter、互动音频或场景声音 |
| `fft()` | 当前FFT频谱dB数据；未建立分析器时返回静默值 |
| `diagnostics()` | 缓存、准备目标、时钟、音源状态等诊断 |
| `dispose()` | 永久销毁；不能再次启动，应仅在宿主卸载时使用 |

网络和解码失败通常写入 `snapshot().error`，而不是让 load Promise 拒绝。调用方等待 loading=false 后必须检查 error；不能只用 catch 判定载入成功。传入有效 Track 是前置条件，不支持 undefined 或空曲库。

`onEnded`、`onTrackStarted(track)` 是单一宿主回调，现有React UI已用于队列前进和写入播放历史。直接覆盖会破坏这些功能。嵌入现有页面时使用 subscribe 观察，只有独立宿主才负责设置这两个回调。

```js
const {engine} = window.audioPlayer;
const render = () => {
  const state = engine.snapshot();
  console.log(state.track?.name, state.playing, state.error);
};
render();
const unsubscribe = engine.subscribe(render);
// 不再观察时 unsubscribe()；不要为了停止观察而 dispose() UI正在使用的引擎。
```

状态结构：

```ts
interface PlaybackState {
  track: Track | null;
  playing: boolean;
  loading: boolean;
  progress: number;              // 0..1，载入进度，不是播放位置
  duration: number;
  mode: 'off' | 'track' | 'ab';
  repeatCount: number | null;
  a: number;
  b: number;
  volume: number;
  error: string | null;
  revision: number;
}
```

`position()` 用于播放进度；snapshot.progress 用于载入进度。循环在 AudioBufferSourceNode 上进行，不会每轮重新下载。预加载与正式 load 共享准备Promise，PCM缓存最多3首。素材自带静音不会自动裁剪，任意AB端点波形不连续也可能产生点击声。

## EQ、队列与历史

固定频段：`[31,62,125,250,500,1000,2000,4000,8000,16000]` Hz，`gains` 恰好10个数。UI曲线通过控制点表示各段设置，不把它误当成物理滤波器叠加响应。内核为 Q=1.4 的 peaking 链、25ms线性dB渐变，末端有限幅；正负dB不能使用通用指数渐变。

临时队列是当前React页面的会话状态，不是 AudioEngine 自己的播放列表API。它支持插入下一首、加入队尾、移动和移除，优先于原歌单；结束后继续原歌单锚点的下一首。加入临时队列会退出无限单曲／AB循环，已有有限次数仍执行完。临时队列、AB点和本次播放位置当前不跨刷新保存。

默认历史只记录一次成功的新曲目播放；预加载、暂停／继续、跳转或同一原生循环不会重复记入。历史的 playedAt 是 Date.now() **毫秒**，与引擎的秒单位不同。

## 浏览器持久化

使用 localStorage，同一origin内保存，不接后端。解码PCM缓存是内存缓存，不是这些JSON偏好的一部分。

| key | 格式 |
|---|---|
| `tap.eq` | `{enabled:boolean,gains:number[10]}` |
| `tap.eqPresets` | `{version:1,presets:{id,name,gains}[]}`；可有多个命名预设 |
| `tap.eqSelected` | 当前预设ID字符串 |
| `tap.history` | `{version:1,entries:{trackId,playedAt}[]}`，新记录在前 |
| `tap.playlists` | `{version:1,lists:{id,name,trackIds}[]}` |
| `tap.characters` | `{version:1,entries:CharacterEntry[]}`，不截断人物数量 |
| `tap.favorites` | 歌曲ID数组 |
| `tap.repeatCounts` | `Record<trackId,integer1..9999>` |
| `tap.volume` / `tap.loop` | 音量数字／循环模式字符串 |
| `tap.background` / `tap.activePlaylist` | 背景ID／当前歌单ID或null |
| `tap.shuffle` / `tap.sceneEffects` / `tap.bloom` / `tap.interactions` | boolean |
| `tap.controllerWidth` | null自动，或720..1600 px；窄屏仍自适应 |

读写本地状态优先通过现有UI及模型验证函数。不要把 localStorage 当作运行时消息总线：任意手改值不会自动通知已挂载的React状态。

## Library 与静态资源

类型：[src/types.ts](../src/types.ts)。`GET /data/library.json`：

```ts
interface Library {
  tracks: Track[];              // 非空
  backgrounds: Background[];    // 非空，使用无人场景
  defaultTrack: string;
  character: {skeletonUrl:string; atlasUrl:string; version:string;
    skin:string; animation:string}; // 旧的单人物元数据，当前人物管理器独立读取目录
  counts: {tracks:number; verifiedBundles:number; unresolved:number};
}
interface Track {
  id:string; name:string; filename:string; url:string;
  category:string; duration:number; sampleRate:number;
  channels:number; samples:number; bytes:number;
  source:string; sourceSha256:string; labelBasis:string;
  nameKey?:string; recordUid?:number; description?:string;
  composer?:string; gameNames?:Record<string,string>;
}
interface Background {id:string; name:string; url:string; people:boolean}
```

id 是稳定标识，不能用数组序号代替。仅有名字并不能证明是游戏内显示名；官方名映射需要原表中的明确sound-key关联。bytes是字节数，samples为帧数，duration为秒。音频和背景 URL 指向自己的本地静态文件；仓库不提供对应内容。

| URL | 内容 |
|---|---|
| `/data/characters/index.json` | `{units: CharacterSummary[]}` |
| `/data/characters/<unitId>.json` | `CharacterUnit` 与该人物的可用便装 |
| `/data/interaction-audio.json` | 互动选择表和对应音频URL，类型见 src/engine/interactions.ts |
| `/data/interactions/*.runtime.json` | 对应的原特效运行数据，须私下准备 |
| `/assets/*`、`/media/*` | 本地媒体及atlas页面 |

启动检查还会对清单执行 HEAD。服务器不应将缺少的 `/data/*.json` 回退成 HTML。当前路径以站点根目录为基准，不保证放到GitHub Pages的仓库子路径直接可用。

## 人物目录与实例

源码合同：[src/characters-model.ts](../src/characters-model.ts)。

```ts
interface CharacterSummary {
  id:number; name:string; portrait:string|null;
  defaultOutfit:number; outfitCount:number; url:string;
}
interface CharacterUnit {id:number; name:string; outfits:CharacterOutfit[]}
interface CharacterOutfit {
  id:number; name:string; isDefault:boolean; portrait:string|null; skin:string;
  actor:{id:string;skeletonUrl:string;atlasUrl:string;unitySkeletonScale:number};
  bounds:{x:number;y:number;width:number;height:number};
  animations:{name:string;duration:number}[];
  defaultAnimation:string;
  gestures:('pinch'|'pat'|'tickle'|'smash')[];
}
interface CharacterEntry {
  id:string;                    // 独立实例ID，同人物可重复添加
  unitId:number; outfitId:number; animation:string; loop:boolean;
  position?:{x:number;y:number}; // 相对当前可用场景区域的原点位置
  rotation?:number;             // 角度，持久化时为度数，不是弧度
  size?:number;                 // 用户缩放倍率 .5..2
  baseScale?:number;            // 已布置人物的基础骨骼显示比例
  order?:number;                // 值越大越靠前，相同值按实例顺序
}
```

bounds来自原二进制骨骼的y-down设置姿态；unitySkeletonScale是原Unity导入单位，不等于size/baseScale。动作名必须真实存在，不能把其他模型的名字强套进来。互动只有同时具备原骨骼和动画时才启用。

`ActorLayer` 位于 src/actors，支持动态非负整数槽位；剧情项目的七槽位限制不应用到音乐人物场景。布置直接在可见人物中心旋转／缩放，原生指针捕获，在松手时持久化，Escape取消。图片UI不需要把游戏骨骼或图集纳入Git。

## 内部调试与错误边界

人物层挂载时可以检查 `audioPlayer.actors.getDiagnostics()`、`spatialEditor.getHandles()` 和 gestureEvents，但这些仅用于验证，不是稳定外部控制协议。内部骨骼、音源对象和Map的改写会绕过取消、音频时序或存储流程。

资源下载、解码和互动缺项会进入现有错误／诊断流程。EQ有独立错误边界，避免工具异常清空整个页面；这不替代真实音频和浏览器回归。完整准备与测试说明见 [DEVELOPMENT](DEVELOPMENT.md)。
