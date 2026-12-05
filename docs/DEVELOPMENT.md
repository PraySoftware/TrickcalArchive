# 开发与验收

## 环境

Node.js 24，使用仓库锁文件安装：

```sh
npm ci
npm test
npm run build
```

默认 `npm test` 只运行 [`test-suites.json`](../test-suites.json) 中的 unit 清单，使用合成对象、数学状态和代码合同，不读取游戏资产。当前57项默认测试可在无资源的新克隆中运行。

可检查可选 Python 准备工具语法：

```sh
npm run test:python
```

该命令仅进行语法编译，不代表导出管线已经运行。

## 本地资源验收

导入对应资源和私有 evidence 后再执行：

```sh
npm run assets:check
npm run test:assets
```

asset 清单含人物真实图集和音乐名称来源证据测试；缺少相应文件时失败是缺少前置数据，不应改成伪造通过。`tools/verify_*.js` 或 `tools/verify-*.cjs` 是 Playwright CLI `run-code --filename` 函数脚本，不是普通 Node 入口。它们依赖已运行的完整资源项目，部分会清理测试浏览器的 localStorage，必须使用私有测试会话，不能连到使用者正在操作的窗口。

人物布置回归：`tools/verify-placement-loading-race.cjs` 用可控骨骼加载延迟验证加载中刷新、便装切换后立即切回、拖动时页面更新及位置保存；`tools/verify-youngchun-placement.cjs` 验证迎春的直接旋转、缩放、刷新恢复和 Escape 取消。

生产构建输出为 dist。游戏字体未导入时，Vite 可能报告这些运行时 URL 没有在构建时解析；这是源码发布的资源边界，不要为了消除提示把字体加入 Git。Spine 运行时较大，构建可能提示 chunk 大小；音乐分支按人物启用情况延迟加载。

## 提交与发布

```sh
git add <准备发布的源码和文档>
npm run audit:publication
npm run check
```

审计针对 Git 暂存区实际内容，校验图片白名单、资源目录、二进制类型和可能的凭据。不要使用 `git add -f public/data` 绕过忽略规则。允许的 UI 图片新增或变更须先人工确认内容，再更新 ui-assets.json 的路径与 SHA-256。

本次发布以当前源码生成独立初始提交，没有导入原本地仓库的 Git 历史；不能用后续 .gitignore 消除已经进入历史的游戏资源。分支 `audio-player` 是独立项目根目录，不应与另一分支的文件直接合并。

默认开发端口为 5180。两个项目建议分别克隆和启动；浏览器存储以 origin 隔离。API、资源包结构和目录根路径限制见 [API](API.md) 与 [RESOURCES](RESOURCES.md)。
