# 剧情回放器 API

此项目没有账号、上传或业务 REST 服务。浏览器从同一站点读取静态资源；集成入口是浏览器 `window.storyteller` 和 TypeScript 源码模块。下面描述当前版本，不把调试对象当作已发布的 npm SDK。

开发者：祈愈工造 Pray Software。游戏版权：EPID Games。示例只说明调用方式，游戏数据和媒体不随仓库发布。

## 启动与地址参数

先导入 [资源包](RESOURCES.md)，运行 `npm run dev`，等待 `window.storyteller` 出现。无资源时仅显示准备页，不创建这个对象。

| 参数 | 含义 |
|---|---|
| `episode=<UID>` | catalog 已准备的篇章 UID；不是 chapter UID。缺省101001001 |
| `event=<UID>` | 初次加载定位到当前篇章中存在的正安全整数事件；后续切篇不再套用 |
| `manual` | 参数存在即启用手动时钟，`manual=false` 也会启用 |
| `name=<文字>` | 本地玩家显示名，默认“教主” |
| `affinity=<数字>` | 互动预览亲密等级，有限正数有效，默认5；不是账号等级 |
| `reaction=<数字>` | 互动预览值，默认1；不把 ReactionLv 当作额外反应门槛 |

语言、速度和音量通过界面或状态接口调整，没有对应的 URL 参数。所有资源 URL 从站点根目录起算；仓库子路径部署需要另行适配。

## 浏览器入口

定义位置：[src/main.ts](../src/main.ts)。

| 成员 | 类型／返回 | 合同 |
|---|---|---|
| `player` | `StoryPlayer` getter | 当前篇章的状态机；切篇后会换实例 |
| `scene` | `StoryScene` getter | 当前渲染场景；切篇后会换实例 |
| `app` | Pixi `Application` getter | 当前画布应用 |
| `uiAudio` / `popups` | 音频／弹窗控制器 getter | 内部诊断及集成对象；不要绕过正常状态入口制造并行播放 |
| `catalog` | `ReplayCatalog` | 只有已经准备的章节和篇章元数据 |
| `loadEpisode(uid)` | `Promise<void>` | 收集并加载当前篇依赖、清理旧场景后切换；参数是篇章UID |
| `changeLanguage({kind,value})` | `Promise<void>` | `kind='ui'|'story'|'voice'`；保持当前回放位置并重载相应资源 |
| `snapshot()` | `StorySnapshot` | 当前状态快照 |
| `diagnostics()` | 对象 | 场景、加载、语言、历史、弹窗、音频等诊断；细节可能随实现变化 |
| `seek(uid)` | `void` | 调试跳转；加载期间不执行，历史会重建／清除；之后等待 scene.whenReady() |
| `tick(seconds)` | `void` | 开启手动时钟并推进场景/UI、渲染一帧；应按小时间步调用 |
| `setManual(value)` | `void` | 切换是否由外部推进时钟 |

`loadEpisode` 失败时会拒绝 Promise，调用方应等待并处理异常。`changeLanguage` 会在内部捕获错误并显示加载失败界面，因此 Promise 正常返回并不保证切换成功；切换后应核对 `diagnostics().languages` 和 `window.storyLoading.snapshot()`。切篇后重新读取 getter，不要继续持有旧 scene/player。启动失败、资源缺失或未准备篇章不是可以忽略的成功状态。

```js
while (!window.storyteller) await new Promise(requestAnimationFrame);
const api = window.storyteller;
const episode = api.catalog.chapters[0].episodes[0];
await api.loadEpisode(episode.uid);
await api.scene.whenReady();
console.log(api.snapshot().phase);

await api.changeLanguage({kind: 'story', value: 'ja'});
await api.changeLanguage({kind: 'voice', value: 'jpn'});
```

文字语言为 `zh-CN | zh-TW | en | ja`；语音为 `kor | jpn`。UI与剧情文字独立保存。缺少对应语音时不应拿其他角色或其他语言录音替代。

手动复现（不是音频离线渲染）：

```js
api.setManual(true);
const uid = Object.values(api.player.episode.events)[0].Uid;
api.seek(uid);
await api.scene.whenReady();
for (let frame = 0; frame < 60; frame++) api.tick(1 / 60);
api.setManual(false);
```

不要用一次 `tick(10)` 模拟十秒：各子系统有帧步长上限。HTMLAudio的播放仍使用真实时间，手动时钟不能据此证明真实语音结束时序。

## 加载界面诊断

`window.storyLoading` 在加载器建立后可用，比完整 storyteller 入口更早：

| 成员 | 含义 |
|---|---|
| `snapshot()` | 加载阶段、进度和当前文件等状态 |
| `geometry()` | 当前加载页几何布局 |
| `selectHero(uid?)` | `Promise<void>`；选择或重新随机本地加载页人物 |
| `preparedFiles` | 已准备URL的复制数组 |

这是诊断入口。资源清单由正式回放准备流程生成，不能靠修改显示百分比代替真实加载。

## StoryPlayer 源码接口

源文件：[src/engine/story.ts](../src/engine/story.ts)。

```ts
const episode = buildEpisode(chapter, episodeUid, texts, title);
const player = new StoryPlayer(episode);
const unsubscribe = player.subscribe(snapshot => updateView(snapshot));
player.start();
```

`buildEpisode(chapter, uid, texts, title='')` 检查篇章存在、事件 key/Uid/EpisodeUid 一致性；不满足时抛错。`subscribe` 返回取消订阅函数，不会立即回调；初始状态用 `snapshot()` 获取。

| 方法 | 含义／约束 |
|---|---|
| `start()` / `end()` | 进入或结束本地回放状态 |
| `snapshot()` | 返回当前快照 |
| `advance()` | 按当前阶段补全文字或推进事件 |
| `choose(slot)` | 仅在 choice 阶段有效；slot 是原 Branchs 的零基槽号，不是过滤后数组下标；无效调用抛错 |
| `seek(uid)` | 必须是当前篇内存在的事件；清除旧历史 |
| `rewind(uid?)` / `hasPrevious()` | 回到符合源历史规则的旧事件、裁剪后续记录；无可用记录时不回退 |
| `setAuto(bool)` / `setPaused(bool)` | 自动推进及本地状态暂停 |
| `setSpeed(number)` | 有限正速度 |
| `setTexts(map)` | 替换当前本地化字典 |
| `setAutoDelay(seconds)` | 非负自动切句延迟 |
| `tick(seconds)` | 推进状态机时间 |
| `completeText()` | 完成当前文字展示 |
| `completeVisual(epoch)` | 通知视觉门控完成；独立渲染宿主需要正确回传epoch，现有浏览器场景已处理 |
| `setVoiceDuration(seconds,epoch)` | 当前语音时长信息；旧epoch不应影响新事件 |
| `waitForVoiceReplay(epoch)` | 返回接收语音时长元数据的回调；不是播放结束通知，不能在播放结束时调用来模拟同步 |
| `enterMind()` / `revertMind()` | 切换当前事件的内心／表面状态，返回是否切换 |
| `isCurrent(epoch)` | 判断异步结果是否仍属于当前事件 |

快照主要字段：

```ts
type Phase = 'idle' | 'typing' | 'waiting' | 'choice' | 'ended';
interface StorySnapshot {
  epoch: number;
  phase: Phase;
  event: DialogueEvent | null;
  characters: CharacterFrame | undefined;
  text: string;
  plainText: string;
  visibleCharacters: number;
  totalCharacters: number;
  choices: {slot: number; target: number; key: string; text: string}[];
  history: {uid: number; text: string; sender: string}[];
  elapsed: number;
  auto: boolean;
  paused: boolean;
  discontinuous: boolean;
  // 可选 presentation / retiringPresentation 见源码类型
}
```

## 静态数据合同

请求均为同源 `GET`，启动检查还使用 `HEAD`。静态服务器应正确提供 JSON、图片、字体、二进制骨骼和音频类型；数据不存在时返回404，不要把所有 `/data/*` 请求重写成 index.html。

| URL | 内容／源码类型 |
|---|---|
| `/data/catalog.json` | `ReplayCatalog`，见 src/engine/replay-catalog.ts |
| `/data/chapters/<chapterUid>.json` | `ChapterData`；章节UID来自catalog |
| `/data/manifest.json` | `GameManifest`，见 src/types.ts |
| `/data/ui-layout.json` | 原界面层级布局，见 src/ui/prefab.ts |
| `/data/locales/<language>.json` | `Record<string,string>` |
| `/data/costumes/<unitUid>.json` | `CostumeCatalog`，当前出场人物按需请求 |
| 其余JSON与媒体 | 完整启动清单见 resource-contract.json，结构见相关渲染/UI类型 |

```ts
interface ReplayCatalog {
  chapters: {uid:number; title:string;
    episodes:{uid:number; title:string; order?:number}[]}[];
}
interface ChapterData {
  ChapterUid: number;
  episodes: Record<string, {
    events: Record<string, DialogueEvent>;
    characters: Record<string, CharacterFrame>;
  }>;
}
interface DialogueEvent {
  Uid:number; EpisodeUid:number; NextEvent:number;
  TextType:number; TextIndex:string;
  Branchs?:number[]; BranchTexts?:(string|null)[];
  AutoDelay?:number; ForceAuto?:number; TextSpeed?:number;
  TextConnect?:number; Sender?:number; SenderName?:string;
  BubbleMove?:number; BG?:(string|null)[]; BGM?:string;
  [key:string]:unknown;
}
interface CharacterFrame {
  Characters:number[]; // 原剧情七个固定槽
  Moves?:(string|null)[];
  [key:string]:unknown;
}
```

characters 字典以事件UID为key，不是人物UID。文本通过 TextIndex 找本地化字典，NextEvent/Branchs 指向真实事件，不能凭文件顺序猜下一句。

`GameManifest` 需要 ui/images/audio/actors/characters 字典及 fonts 的 regularUrl/cjkUrl/japaneseUrl。可选的 audioLocales、historyPortraits、TMP和UI字体元数据见 [src/types.ts](../src/types.ts)、[src/ui/prefab.ts](../src/ui/prefab.ts)。

```ts
interface ActorAsset {
  id: string;
  skeletonUrl: string;
  atlasUrl: string;
  scale?: number;
  unitySkeletonScale?: number;
}
```

`scale` 是显示比例；`unitySkeletonScale` 是经过原 SkeletonDataAsset 核实的单位，不得用一个去替代另一个。原Unity对象 path ID 是64位标识，JSON应保留为字符串，不能先转成JavaScript浮点数。

## 本地状态与边界

`storyteller.languages.v1` 在 localStorage 保存 `{ui,story,voice}`；速度、音量、剧情历史和便装选择的当前实现主要是当前页面会话状态，不应假称全部持久化。已准备资源由 BrowserResources/Pixi 及浏览器缓存复用；这不是后端云同步，也不是跨所有浏览器永久缓存保证。

详细加载、角色和UI模块是内部接口。集成时以源类型为准，不直接修改私有Map、轨道或加载revision；使用场景入口保持事件、视觉、音频及取消逻辑一致。
