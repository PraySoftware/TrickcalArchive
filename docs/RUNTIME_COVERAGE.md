# Runtime coverage（2026-12-06）

本报告记录 `feat/runtime-coverage` 分支的实际实现、私有资源包和准入结果。目标是把捕获语料中仍会落到“未实现演出”的段落接到原生合同上，并对无法恢复的源缺项保持显式拒绝，而不是用近似资源冒充。

## 实现范围

| 领域 | 代码 | 说明 |
|---|---|---|
| 脚本 Reaction / 对白语音 | `src/engine/script-reactions.ts`、`src/engine/dialogue-voice.ts` | `PlayDialogueReActionSound` 的 Sender 路径、固定语音源和时长等待；空白 Reaction 不再创建路径 |
| 原生移动 | `src/render/moves.ts`、`src/actors/native-animation.ts`、`src/actors/native-blending.ts`、`src/render/native-shake.ts` | 缺失的 builtin 指令、DOTween Shake/循环、原生动作默认与混合表 |
| 特效 / 滤镜 / 粒子 | `src/render/filters.ts`、`src/render/native-particle-material.ts`、`tools/prepare_runtime_effects.py` | NoiseModule、RotationBySpeedModule、OldTV / Simple_Dissolve 原始 GLSL；Mesh/Trail 仍显式拒绝 |
| 人物变体 / 共享 CG | `src/engine/actor-variants.ts`、`src/render/shared-cg.ts` | 逐帧 CharacterType/uid/SkinKey 路由、Sender 共享 CG 动画 |
| Movie CG / 特殊事件 | `src/render/movie.ts`、`src/engine/special-events.ts` | `CGType` 视频通道、BGMSelect、教程名、周年脚本、数值脚本 |
| 集成 / 准入 | `tools/prepare-test-site.py`、`tools/verify-test-site.mjs` | 解析出的音频根、原生皮肤/动作/特效能力检查、真实 Spine 解码 |

## 资源与准入

- 研究输入：`TrickcalRevive`（1.7.0 剧情表、资源 SQLite、Spine manifest、`main_story_recovery/s1`）。
- 私有资源包：`TrickcalStoryteller-runtime-resources`。
- 本轮准备：2,656 候选 → **634 已准备** / 37 准备拒绝 / 1,985 排除（非剧情目录）。
- 浏览器全量准入：219 个唯一 Spine 资产解码，**631 通过** / 40 拒绝（37 准备拒绝 + 3 真实解码/能力检查）。
- 目录：631 段、12 个分类；`excludedFromStoryDirectory=0`。
- 报告文件：`audit/verification.json`、`audit/files-sha256.json`、`audit/admitted-replays.json`、`data/test-catalog.json`。

## 剩余拒绝（40）

| 原因 | 数量 | 处理 |
|---|---|---|
| 特效无转换 runtime | 20 | 战斗 UIParticle 投影尚未建立（`FX_Rude_Skill_1_Roar` 等），保持拒绝 |
| 源音频缺失 | 15 | Ner/Velvet/Butter/Ed/Renewa 等源文件不存在，保持拒绝 |
| 滤镜无转换 runtime | 2 | `Confetti_1` / `1st_Aniversary` 使用 Mesh render mode 4 或 TrailModule |
| 缺移动动画 | 1 | `Serious_4` 不在对应骨骼 |
| 未知移动键 | 1 | `OutSideLeft` 原生函数 0x799e98c 仅导出到 opaque helper，未恢复可执行合同 |
| Spine 解码 | 1 | `BOdy` 区域在 atlas 中缺失（源资产内部不一致） |

## 本轮修复

- 音频：把事件解析出的 source roots 传入 `native_audio`，同一 SFX 名不再从无关 bundle 中选；根据实际 bundle 选择 `Audio/SFX/Scenario` / `Audio/SFX` / `Audio/BGM` 前缀，修复了 73 条歧义与“SFX 引用 BGM”的情况。
- 空白 `Voice` / `Reaction`：按无语音处理，不再生成带尾随空格的路径。
- 历史头像：无图标的 NPC 不再强制导出空头像。
- 粒子：实现 `NoiseModule` 与 `RotationBySpeedModule`；OldTV 原始 GLSL 已可准入；`Fire_1` 因此通过。Noise 使用确定性平滑晶格，不宣称与 Unity 内核逐位一致。
- 怪物皮肤：类型 4/5 属于 `IsBattleStanding`，没有 `AllSkinInfo` 默认行时使用骨骼自带的 `Skin_None`，恢复 101003002/003/005 三段。
- 准入快照：`admitted-replays.json` 只在新一轮准备时刷新，分类脚本不会覆盖它。

## 验证

- `npm test`：353 通过。
- `python -B -m unittest discover -s tests -p "test_*.py"`：50 通过（1 skip）。
- `npm run build`：通过。
- `npm run verify:site -- --pack … --url http://127.0.0.1:5194/trickcal/`：`ADMITTED {"candidates":2656,"accepted":631,"rejected":40,"resourceAccepted":631,"excludedFromStoryDirectory":0}`。
- 独立浏览器抽查：10 段（101/104/107/114/116 各首尾），0 pageerror、0 HTTP ≥400、0 not-ready；截图在 `TrickcalArchive-release-tools/output/runtime-browser-recheck/`。

## 仍未证明

- 战斗 UIParticle 投影、Mesh render mode 4 / TrailModule 尚未建立原生合同。
- Unity Noise 内核、粒子 RNG 与 `OutSideLeft` 的完整原生实现未逐字节恢复。
- 源音频缺失、Spine atlas 区域冲突属于原始资源/导出问题，不能通过替代资源修复。
- 本记录是自动兼容性/准入结果，不是全部 628 段逐句逐帧与原机对照。
