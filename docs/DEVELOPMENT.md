# 开发与验收

## 环境

Node.js 24，使用仓库锁文件安装：

```sh
npm ci
npm test
npm run build
```

默认 `npm test` 只运行 [`test-suites.json`](../test-suites.json) 中的 unit 清单，使用合成对象、数学状态和代码合同，不读取游戏资产。当前356项默认测试可在无资源的新克隆中运行。

Python 的50项纯逻辑测试（1项按依赖跳过）也不需要游戏数据：

```sh
npm run test:python
```

## 本地资源验收

导入对应资源和私有 evidence 后再执行：

```sh
npm run assets:check
npm run test:assets
```

asset 清单含真实图集／字体／原 UI 动画及原表证据测试；缺少相应文件时失败是缺少前置数据，不应改成伪造通过。`tools/verify_*.js` 或 `tools/verify-*.cjs` 是 Playwright CLI `run-code --filename` 函数脚本，不是普通 Node 入口。它们依赖已运行的完整资源项目，部分会清理测试浏览器的 localStorage，必须使用私有测试会话，不能连到使用者正在操作的窗口。

生产构建输出为 dist。游戏字体未导入时，Vite 可能报告这些运行时 URL 没有在构建时解析；这是源码发布的资源边界，不要为了消除提示把字体加入 Git。Spine 运行时较大，构建可能提示 chunk 大小；音乐分支按人物启用情况延迟加载。

## 提交与发布

```sh
git add <准备发布的源码和文档>
npm run audit:publication
npm run check
```

审计针对 Git 暂存区实际内容，校验图片白名单、资源目录、二进制类型和可能的凭据。不要使用 `git add -f public/data` 绕过忽略规则。允许的 UI 图片新增或变更须先人工确认内容，再更新 ui-assets.json 的路径与 SHA-256。

本次发布以当前源码生成独立初始提交，没有导入原本地仓库的 Git 历史；不能用后续 .gitignore 消除已经进入历史的游戏资源。分支 `storyteller` 是独立项目根目录，不应与另一分支的文件直接合并。

默认开发端口为 5194，base 为 /trickcal/。两个项目建议分别克隆和启动；浏览器存储以 origin 隔离。API、资源包结构和挂载路径见 [API](API.md) 与 [RESOURCES](RESOURCES.md)。

测试站的批处理与浏览器准入见 [运维交接](../deploy/OPERATIONS.md)。`tools/verify-test-site.mjs` 和 `tools/smoke-test-site.mjs` 是普通 Node 命令，使用隔离的无头浏览器，不访问用户已打开的会话。
