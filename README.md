<p><img src="public/ui/developer-logo.png" width="480" alt="祈愈工造 Pray Software"></p>

# TickcalAudioPlayer

搭配游戏场景与人物的浏览器音乐播放器。

## 主要功能

- 无缝单曲循环、AB 循环与每首歌的循环次数设置。
- 随机播放、收藏歌单、临时插队与下一首预加载。
- 10 段均衡器、多预设和播放历史，保存在浏览器中。
- 场景特效与辉光；自由添加人物、切换便装和动作，并拖动、旋转、缩放。

## 快速开始

需要 Node.js 24 和已准备的本地资源包，格式见[资源说明](docs/RESOURCES.md)。

```sh
git clone --branch audio-player https://github.com/PraySoftware/TrickcalArchive.git TickcalAudioPlayer
cd TickcalAudioPlayer
npm ci
npm run assets:import -- /path/to/prepared-pack
npm run assets:check
npm run dev
```

打开 <http://127.0.0.1:5180/>。

## 部署

导入资源后构建：

```sh
npm run build
npm run preview
```

`preview` 用于本地检查。正式部署将 `dist/` 放到静态服务器的站点根目录即可，无需后端。资源使用绝对路径，暂不支持 `/项目名/` 这样的子目录部署。

## FAQ

**为什么没有曲库或人物？** 仓库不附带游戏资源，需要先导入本地资源包；人物功能还需要对应骨骼、图集等文件。

**歌单和设置存在哪里？** 保存在当前浏览器的本地存储中，不会同步到其他设备；清理站点数据后会丢失。

**为什么 AB 循环交界处有杂音？** 无缝调度不会自动修复素材中的静音或波形断点，可微调 A、B 端点。首次播放还需要点击页面以启用声音。

[API 文档](docs/API.md) · [开发说明](docs/DEVELOPMENT.md) · [剧情回放器](https://github.com/PraySoftware/TrickcalArchive/tree/storyteller)

---

<sub>开发者：祈愈工造 Pray Software · 游戏版权归属于 EPID Games。</sub>
