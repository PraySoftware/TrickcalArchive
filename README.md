<p><img src="public/ui/developer-logo.png" width="480" alt="祈愈工造 Pray Software"></p>

# TickcalAudioPlayer

原生单曲与 AB 循环、有限循环次数、随机播放、收藏歌单、临时队列、下一首预加载、EQ 多预设、浏览器历史及可自由布置的 Spine 人物。

此分支是播放器源码发布，不包含游戏资源。全新克隆可以安装依赖、运行默认测试和构建；没有本地资源包时，页面显示准备说明，不会伪造剧情或音乐。项目不需要后端，不调用游戏账号服务。

## 开始使用

需要 Node.js 24 及 npm。运行准备工具时才需要 Python 3.11+；纯网页开发不需要 Python、ADB 或游戏设备。

```sh
git clone --branch audio-player https://github.com/PraySoftware/TrickcalArchive.git TickcalAudioPlayer
cd TickcalAudioPlayer
npm ci
npm test
npm run build
npm run dev
```

打开 <http://127.0.0.1:5180/>。独立署名页为 <http://127.0.0.1:5180/about.html>。

已有已准备的本地资源包时，在项目目录执行：

```sh
npm run assets:import -- /path/to/prepared-pack
npm run assets:check
```

Windows 路径也可使用 `D:/PrivatePack`。导入工具只复制本地文件，不下载或提取游戏资源。资源包格式、外部准备工具与运行限制见 [资源说明](docs/RESOURCES.md)。资源缺失时的准备页面使用开发者 Logo 和系统字体，不依赖游戏资产。

## 文档

- [API：浏览器接口、源码模块和数据格式](docs/API.md)
- [本地资源包与准备流程](docs/RESOURCES.md)
- [开发、测试和发布检查](docs/DEVELOPMENT.md)
- [架构与兼容性](docs/ARCHITECTURE.md)
- [提交资源规则](docs/ASSET_POLICY.md)
- [开发及版权署名](COPYRIGHT.md) / [第三方依赖](THIRD_PARTY.md)

剧情回放器在 [`storyteller`](https://github.com/PraySoftware/TrickcalArchive/tree/storyteller) 分支，音乐回放器在 [`audio-player`](https://github.com/PraySoftware/TrickcalArchive/tree/audio-player) 分支。建议分别克隆，避免混用两种资源包。

## 发布范围

只提交源码、合成测试、文档、资源准备／检查工具，以及 `ui-assets.json` 列明的开发者 Logo 和手工界面图标。剧情／本地化表、骨骼、图集及纹理、人物头像、CG、背景、音频、字体、视频、游戏 bundle、着色器导出和原机截图均不上传。旧开发仓库的 Git 历史没有导入。

所有运行资源目前使用 `/data`、`/media` 或 `/assets` 等站点根路径。生产部署应把 `dist/` 放在域名根目录；未实现 GitHub Pages 仓库子路径适配。页面中访问的资源均由自己的静态服务器提供，GitHub 源码仓库不是媒体服务。

---

<sub>开发者：祈愈工造 Pray Software · 游戏版权归属于 EPID Games。</sub>
