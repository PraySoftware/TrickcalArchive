[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](https://github.com/PraySoftware/TrickcalArchive/blob/storyteller/LICENSE)

<p><img src="public/ui/developer-logo.png" width="480" alt="祈愈工造 Pray Software"></p>

# TrickcalStoryteller

在浏览器中回放游戏剧情。

## 主要功能

- 按游戏分类选择已检查的剧情，全窗口／全屏回放。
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

目录入口：<http://127.0.0.1:5194/trickcal/>。目录需要自动准入生成的 `data/test-catalog.json`；已有单独资源包可直接使用 `player.html?episode=<UID>`。

## 部署

导入资源后构建：

```sh
npm run build
npm run preview
```

`preview` 用于本地检查。默认部署路径为 `/trickcal/`，代码和私有资源分开交付，无需后端。完整步骤、批量准备／检查命令和 Nginx 配置见[运维交接](deploy/OPERATIONS.md)。

## FAQ

**为什么打开后只有资源准备提示？** 这个仓库不附带游戏资源，需要先导入匹配版本的资源包。

**如何打开指定剧情？** 目录页使用 `?episode=<篇章UID>`；独立播放器使用 `player.html?episode=<篇章UID>`。对应篇章必须已准备且通过目录准入。

**为什么没有声音？** 先点击页面解除浏览器的自动播放限制，再检查声音设置及语音资源是否齐全。

[API 文档](docs/API.md) · [开发说明](docs/DEVELOPMENT.md) · [音乐回放器](https://github.com/PraySoftware/TrickcalArchive/tree/audio-player)

---

<sub>开发者：祈愈工造 Pray Software · 游戏版权归属于 EPID Games。</sub>


## 许可证

本仓库原创内容采用 [MITNC-1.0](https://github.com/PraySoftware/TrickcalArchive/blob/storyteller/LICENSE)。

本许可证仅适用于本仓库权利人有权授权的原创内容。第三方代码、依赖、主题、游戏素材、原作及其衍生翻译的权利和原有许可不受本许可证变更影响。
