# Runtime coverage（2026-12-06）

本报告记录 `feat/runtime-coverage` 分支的实际实现、私有资源包和准入结果。目标是把捕获语料中仍会落到“未实现演出”的段落接到原生合同上，并对无法恢复的源缺项保持显式拒绝，而不是用近似资源冒充。

## 实现范围

| 领域 | 代码 | 说明 |
|---|---|---|
| 脚本 Reaction / 对白语音 | `src/engine/script-reactions.ts`、`src/engine/dialogue-voice.ts` | `PlayDialogueReActionSound` 的 Sender 路径、固定语音源和时长等待；空白 Reaction 不再创建路径 |
| 原生移动 | `src/render/moves.ts`、`src/actors/native-animation.ts`、`src/actors/native-blending.ts`、`src/render/native-shake.ts` | 缺失的 builtin 指令、DOTween Shake/循环、原生动作默认与混合表 |
| 特效 / 滤镜 / 粒子 | `src/render/filters.ts`、`src/render/native-particle-material.ts`、`tools/prepare_runtime_effects.py` | NoiseModule、RotationBySpeedModule、OldTV / Simple_Dissolve 原始 GLSL；Mesh/Trail 已按源模块实现 |
| 人物变体 / 共享 CG | `src/engine/actor-variants.ts`、`src/render/shared-cg.ts` | 逐帧 CharacterType/uid/SkinKey 路由、Sender 共享 CG 动画 |
| Movie CG / 特殊事件 | `src/render/movie.ts`、`src/engine/special-events.ts` | `CGType` 视频通道、BGMSelect、教程名、周年脚本、数值脚本 |
| 集成 / 准入 | `tools/prepare-test-site.py`、`tools/verify-test-site.mjs` | 解析出的音频根、原生皮肤/动作/特效能力检查、真实 Spine 解码 |

## 资源与准入

- 研究输入：`TrickcalRevive`（1.7.0 剧情表、资源 SQLite、Spine manifest、`main_story_recovery/s1`）。
- 私有资源包：`TrickcalStoryteller-runtime-resources`。
- 本轮准备：2,656 候选 → **651 已准备** / 20 准备拒绝 / 1,985 排除（非剧情目录）。
- 浏览器全量准入：219 个唯一 Spine 资产解码，**649 通过** / 22 拒绝（20 准备拒绝 + 2 真实解码/能力检查）。
- 目录：649 段、12 个分类；`excludedFromStoryDirectory=0`。
- 报告文件：`audit/verification.json`、`audit/files-sha256.json`、`audit/admitted-replays.json`、`data/test-catalog.json`。

## 互动语音覆盖

- `HeroAffinityReaction` 的 262 个可解析皮肤组、2,659 行全部进入 `interactions.json`，覆盖 131 个 hero/NPC 单位。
- 导出 1,665 条韩语互动音频；每行按 `logicalVoicePath` 的精确路径选择，不再用“第一个同名 AudioClip”兜底。
- Kommy（10003）与 Butter（10029）的 10 条 pat/tickle/smash 语音均已有 `audioKey`。
- 仍有 274 条显式 `interaction-audio-unresolved`，包括 Youngchun 的 `Voice_Youngchun_Touch1_1/_2`、`Touch2_1/_2` 等源缺项；没有用别名或基础语音替代。

## 剩余拒绝（22）

| 原因 | 数量 | 处理 |
|---|---|---|
| 源音频缺失 | 15 | Ner/Velvet/Butter/Ed/Renewa 等源文件不存在，保持拒绝 |
| 特效无转换 runtime | 5 | `FX_RimChaos`/`FX_Lion` 的 Smoothstep 溶解、`FX_KommySwim` 的 URP Unlit shader、`FX_Augment_29`/`FX_Naia` 的 SubModule |
| 缺移动动画 | 1 | `Serious_4` 不在对应骨骼 |
| Spine 解码 | 1 | `BOdy` 区域在 atlas 中缺失（源资产内部不一致） |

## 本轮修复

- 音频：把事件解析出的 source roots 传入 `native_audio`，同一 SFX 名不再从无关 bundle 中选；根据实际 bundle 选择 `Audio/SFX/Scenario` / `Audio/SFX` / `Audio/BGM` 前缀，修复了 73 条歧义与“SFX 引用 BGM”的情况。
- 空白 `Voice` / `Reaction`：按无语音处理，不再生成带尾随空格的路径。
- 历史头像：无图标的 NPC 不再强制导出空头像。
- 粒子：实现 `NoiseModule`、`RotationBySpeedModule`、`ClampVelocityModule`；OldTV 原始 GLSL、`FX_TEX_Tint` 已可准入；`Fire_1` 和 `FX_Rude_Skill_1_Roar` 因此通过。Noise 使用确定性平滑晶格，不宣称与 Unity 内核逐位一致。
- 战斗投影：`DialogueEffectBase.SetData` RVA0x79a2d48 对 `EffectResourceType=2` 应用 `EffectScale*100`，`effects.ts` 已有该乘数；导出器现在把 prefab 祖先 scale/position 写入 runtime definition，并标记 `nativeProjection.verified`，恢复 10 段 `FX_Rude` 剧情。3D 倾斜和全局 canvas scale 仍按限制记录。
- Mesh：导出 `ParticleSystemRenderer.m_Mesh` 的顶点/UV/三角形，支持 Unity 内置 quad，补上 3D RotationModule、gravity 和单行 UV 动画；`1st_Aniversary` 与 Mesh 战斗特效已能通过定义校验。
- Trail：按 `TrailModule` 的 lifetime 保留 12 个历史位置，生成 `SimpleMesh` ribbon；宽度使用 `widthOverTrail`，颜色沿用粒子颜色并乘 0.7 alpha，**未实现 `colorOverTrail` 渐变**，也未做逐像素原机对照。`Confetti_1` 的 7 段因此恢复准入，但该颜色差异是已知限制。
- OutSideLeft：`MC_OutSideLeft` 的 channel-1 分支从 0x2a5788c/0x2a579bc 读取原生 ±3000 位置并立即设置；内置移动现在直接映射该合同，恢复 116004001。
- UI 特效缩放：UI prefab emitter 的 `pixelScale=100`；`Cartoon_Focus_*` 速度线按 0.25 父级缩放，其它 UI 特效（含 `Cartoon_Boom_1` 敲头冲击）保持 authored scale。战斗 `EffectResourceType=2` 仍乘 100。
- Focus 速度线：源 prefab 每秒发射 45/30 条 stretched billboard，原生 UI 实际只显示少量细射线；当前渲染器限制可见数量为 7，线宽在 5%–14% 之间变化，并把每条线从中心椭圆（约 2000×1100 局部单位）的 Graphics hole 遮罩，线宽在 12%–24% 之间变化。遮罩是硬边椭圆，不是真正逐像素羽化。
- 互动语音：`prepare_interactions.py` 不再只选六名 standing 角色，改为全部可解析 reaction 组；补上 Kommy/Butter 等角色的精确语音路径。
- 便装：`prepare_costumes.py` 为 131 个 hero/NPC 单位导出 catalog；`prepare-test-site.py` 不再用空 stub 覆盖真实 outfits，并递归复制 catalog 引用的 actor/portrait/audio/effect 媒体。缺失的非默认 standing 或效果按 `missingOutfits`/`missingEffects` 显式记录。
- 效果加载：`EffectLayer` 现在优先使用 entry manifest 的 `effectResources` URL，不再把所有非内置 effect 误报为“无 runtime definition”。
- 怪物皮肤：类型 4/5 属于 `IsBattleStanding`，没有 `AllSkinInfo` 默认行时使用骨骼自带的 `Skin_None`，恢复 101003002/003/005 三段。
- 准入快照：`admitted-replays.json` 只在新一轮准备时刷新，分类脚本不会覆盖它。

## 验证

- `npm test`：360 通过。
- `python -B -m unittest discover -s tests -p "test_*.py"`：50 通过（1 skip）。
- `npm run build`：通过。
- `npm run verify:site -- --pack … --url http://127.0.0.1:5194/trickcal/`：`ADMITTED {"candidates":2656,"accepted":649,"rejected":22,"resourceAccepted":649,"excludedFromStoryDirectory":0}`。
- 独立浏览器抽查：10 段（101/104/107/114/116 各首尾），0 pageerror、0 HTTP ≥400、0 not-ready；截图在 `TrickcalArchive-release-tools/output/runtime-browser-recheck/`。

## 仍未证明

- 战斗 UIParticle 投影、Mesh render mode 4 / TrailModule 的逐像素颜色渐变尚未与原机逐帧对照；Trail 的 `colorOverTrail` 仍未实现。
- Unity Noise 内核、粒子 RNG 与 `OutSideLeft` 的完整原生实现未逐字节恢复。
- 源音频缺失、Spine atlas 区域冲突属于原始资源/导出问题，不能通过替代资源修复。
- 本记录是自动兼容性/准入结果，不是全部 628 段逐句逐帧与原机对照。


