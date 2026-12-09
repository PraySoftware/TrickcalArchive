# 测试站验收记录

快照：游戏 1.7.0，2026-12-09 自动准入与 Golden Fidelity 回归。

- 素材齐全候选：2,656 段。
- 私有包准备：656 段；15 段准备拒绝（均为源音频缺失）；1,985 段不属于正式剧情目录。
- 浏览器全量准入：**654 段通过**；17 段拒绝；`excludedFromStoryDirectory=0`。
- 目录构成：372 段 `standard-story`、282 段 `affinity-story`，覆盖 12 个分类。
- 全量检查：文件依赖与 SHA-256、完整文字/语音组合、219 个唯一 Spine 资产真实解码、40/40 运行时特效/滤镜校验、图集/图片、皮肤/动作、情绪图标、移动和原生音频身份。
- Golden 视觉与行为门禁（`npm run verify:fidelity`）：**17 / 17 通过**（含 `Cartoon_Focus_*` 速度线、旁白 `#d4d4d4` 对比度、多种文本、12 Hz 对话框抖动、UI 音效 0 网络 / 0 `blob:` 请求、弹窗 Type5 缩放保护与新增 5 段战斗特效）。
- 369 项 TypeScript 单元测试、26 项 Worker 部署测试、50 项 Python 测试（1 skip）、发布审计及生产构建全部通过。
- 剩余 17 条真源缺项拒绝与未恢复边界见 [RUNTIME_COVERAGE.md](RUNTIME_COVERAGE.md)。

这是一份自动兼容性检查和抽查记录，不是全部片段逐帧对照原机的认证。远端地址尚未部署验收。私有完整报告保存在资源包 `audit/` 中，不随源码发布。交接入口：[OPERATIONS.md](../deploy/OPERATIONS.md)。

## 分类修正（历史）

12-05 的首轮 2,097 段包含 1,894 段无正式篇名的宴会厅等互动短对话；当时的正式剧情目录为 203 段。12-06 的 628 段已经按 `storyDirectoryEpisodes` 重新分类，短对话不再计入目录。旧的 `audit/admitted-replays.json` 是分类前的准入快照，不是当前目录的替代品。
