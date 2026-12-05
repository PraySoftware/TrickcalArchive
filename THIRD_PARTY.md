# 第三方依赖

此表记录源码使用的主要依赖，不将项目整体或全部依赖标为同一许可。具体条款以对应版本的上游 LICENSE 为准。

| 依赖 | 许可 |
|---|---|
| `pixi.js` | MIT |
| `@esotericsoftware/spine-pixi` | Spine Runtimes License Agreement |
| `react` | MIT |
| `react-dom` | MIT |
| `tone` | MIT |
| `@radix-ui/react-dialog` | MIT |
| `@radix-ui/react-slider` | MIT |
| `lucide-react` | ISC |

Spine 运行时适用单独许可；完整通知见 [Spine Runtimes License Agreement](THIRD_PARTY_NOTICES/Spine.txt)。运行时、字体及游戏资源的许可相互独立。Node依赖通过 `npm ci` 安装，不随Git提交 `node_modules` 或构建包。
