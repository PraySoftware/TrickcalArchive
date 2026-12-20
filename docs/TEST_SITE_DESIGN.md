# 测试包装站设计

目标地址：https://archive.praysoftware.moe/trickcal/。

包装层以分类目录展示自动准备、静态检查和浏览器检查通过的剧情；失败候选只写报告。点击卡片进入同页独立全窗口 iframe，并尝试浏览器全屏；深链接或被浏览器拒绝时保留全窗口和手动全屏按钮。

包装层根据 navigator.languages 与手动设置选择界面／剧情／语音，按该剧情已有的完整组合回退。播放器通过显式 URL 参数接收 episode、ui、story、voice、catalog、manifest；播放器本身不读取浏览器语言。

资源通过统一挂载路径适配 /trickcal/。开发服务使用外部私有资源目录；生产代码与游戏资源包分别交付，资源不进入 Git。自动化从既有素材清单逐批生成候选包，校验真实骨骼、皮肤、动作、文本和文件依赖，浏览器检查后才写正式目录。

运维交接提供构建、私有资源传输、Nginx子路径、缓存、验收、原子切换和回滚步骤。没有服务器权限时交付可部署文件与文档，不宣称已上线。
## 本地剧院选择界面

`src/test-site/theater-pixi.ts` 负责剧院导航和渲染，`site.ts` 负责加载目录、字体和播放器。预览使用外部资源包。资源包和设备原始文件均不随前端构建发布。

在已有 `data/test-catalog.json` 和 `data/story-ui.json` 的资源包上更新剧院数据。以下 PowerShell 示例从仓库根目录执行。提取器需要 UnityPy、Pillow，imageio-ffmpeg，以及 TrickcalRevive 中的 Android 资源、资源索引和解码表。

```powershell
$env:TRICKCAL_RESOURCE_ROOT = (Resolve-Path ../TrickcalArchive-release-20261219-local/pack).Path
python -B tools/extract-story-prefabs.py --revive ../TrickcalRevive --pack $env:TRICKCAL_RESOURCE_ROOT
npm run dev
```

已有新版资源包时可以跳过提取。版本 2 的 `data/story-prefabs.json` 包含章节海报布局、中文绑定、动画曲线和重映活动映射。更新时需同步 `media/story-ui/` 中对应的图像和骨骼资源。

在另一个终端执行下面的检查。它使用独立的 Chrome 会话，依赖国服中文目录、前两季主线和迷你活动数据。可通过 `CHROME_CHANNEL` 切换 Playwright 的浏览器通道。

```powershell
node tools/verify-theater.mjs http://127.0.0.1:5194/trickcal/ output/playwright/theater
node tools/verify-theater-directory.mjs http://127.0.0.1:5194/trickcal/ output/playwright/directory
```

脚本检查中文字体加载、主线赛季往返、选集切章、播放后返回、使徒列表滚动、重映馆分类和多个横屏宽高比，并保存截图。动画帧、灯光和字形仍需对照实机录屏检查。

目录检查遍历主线两季、次元、再次查看的三个页签和使徒列表，逐组进入选集并与目录票号核对。主线海报通过预制件的 SkeletonGraphic 找到对应骨骼、皮肤和动画。检查前 3 张时同时比较不同时间点的画面和骨骼轨道时间。第二季《零分共同体》预制件没有可用的海报骨骼，保留静态封面。

### 重映馆

在同一台开发服务器上运行全目录检查。

```powershell
node tools/verify-reruns.mjs http://127.0.0.1:5194/trickcal/ output/playwright/reruns
node tools/verify-reruns.mjs http://127.0.0.1:5194/trickcal/ output/playwright/completed --completed
```

按 RerunDatas 的赛季、分组和顺序匹配章节。目录里同名的序章单独放入「其他活动」，每个章节只计入一次。根据平板对照推断，主题剧院和永生在未看完时使用章节脚本首张 CG 和 WindowStoryRerun_ImageScreen 曲线。找图时要跨集读取。《湖中仙女》从第二集取图，《献给你的赞颂》使用 CG_Chap01_00。看完本地可用的全部票后改用 LobbyInfo 引用的 Highlight 骨骼。迷你活动使用 MiniEvent 的插画。进度只来自本地标记。

未看完时优先使用 MixedEventMainLobbyInfo 的活动音乐，缺失时使用 LobbyInfo 的 Highlight 配乐。迷你活动读取 MiniEvent。部分跨版本档案没有大厅配置，使用同章首次有效剧情配乐。测试以独立浏览器会话分别检查未看和看完状态，追踪播放的循环音轨与切页时的音频实例。网页保留活动页的剧情按钮，不连接游戏账号、战斗、商店或奖励系统。

生成新资源包时，先按项目流程准备并验证剧情目录，再运行 split-locales.py 和 extract-story-prefabs.py。市长篇的 16 段插画共用 CG_GlobalEvent02 骨骼，不能用同名的 Cubemap 替代。浏览器检查遍历全部活动和档案章节，检查银幕、入场、票数、返回选中项、推荐栏、排序及宽屏选片。它不会逐集播放到结尾。
