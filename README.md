<p><img src="public/ui/developer-logo.png" width="480" alt="祈愈工造 Pray Software"></p>

# TrickcalStoryteller

在浏览器中回放游戏剧情。

## 主要功能

- 剧情分支、自动播放、历史回看与语音重播。
- 独立切换界面、剧情和语音语言。
- 当前出场人物的便装与捏脸、挠痒、敲头互动。
- 回放前预加载资源，显示加载进度。

## 快速开始

需要 Node.js 24 和已准备的本地资源包，格式见[资源说明](docs/RESOURCES.md)。

```sh
git clone --branch storyteller https://github.com/PraySoftware/TrickcalArchive.git TrickcalStoryteller
cd TrickcalStoryteller
npm ci
npm run assets:import -- /path/to/prepared-pack
npm run assets:check
npm run dev
```

打开 <http://127.0.0.1:5174/>。

## 部署

导入资源后构建：

```sh
npm run build
npm run preview
```

`preview` 用于本地检查。正式部署将 `dist/` 放到静态服务器的站点根目录即可，无需后端。资源使用绝对路径，暂不支持 `/项目名/` 这样的子目录部署。

## FAQ

**为什么打开后只有资源准备提示？** 这个仓库不附带游戏资源，需要先导入匹配版本的资源包。

**如何打开指定剧情？** 使用 `?episode=<篇章UID>`；对应篇章必须已包含在资源包中。

**为什么没有声音？** 先点击页面解除浏览器的自动播放限制，再检查声音设置及语音资源是否齐全。

[API 文档](docs/API.md) · [开发说明](docs/DEVELOPMENT.md) · [音乐回放器](https://github.com/PraySoftware/TrickcalArchive/tree/audio-player)

---

<sub>开发者：祈愈工造 Pray Software · 游戏版权归属于 EPID Games。</sub>
