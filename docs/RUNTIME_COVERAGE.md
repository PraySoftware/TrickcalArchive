# Runtime coverage（2026-12-09）

本报告记录 `feat/runtime-coverage` 分支的实际实现、私有资源包和准入结果。目标是把捕获语料中仍会落到“未实现演出”的段落接到原生合同上，并对无法恢复的源缺项保持显式拒绝，而不是用近似资源冒充。

## 实现范围

| 领域 | 代码 | 说明 |
|---|---|---|
| 脚本 Reaction / 对白语音 | `src/engine/script-reactions.ts`、`src/engine/dialogue-voice.ts`、`src/engine/audio.ts` | `PlayDialogueReActionSound` 的 Sender 路径、固定语音源和时长等待；`WebAudioSfxPool` 内存缓存单次解码，避免 UI 按钮/弹窗音效重复发起请求；暴露 `activeAudio` 稳定源键元数据 |
| 原生移动 / 抖动 / 缓动 | `src/render/moves.ts`、`src/render/bubble-motion.ts`、`src/render/camera.ts`、`src/actors/native-animation.ts`、`src/actors/native-blending.ts`、`src/render/native-shake.ts` | 缺失的 builtin 指令、DOTween Shake/循环、`BubbleMove=3/4` 12 Hz `vibrato=12` 原生频率、统一确认 CN 1.7 `DOTweenSettings` 默认 `OutQuad` |
| 特效 / 滤镜 / 粒子 | `src/render/unity-particle/math.ts`、`src/render/filters.ts`、`src/render/effects.ts`、`src/render/native-particle-material.ts`、`tools/prepare_runtime_effects.py` | 统一粒子数学底座、`StretchedBillboard` 90° UV 旋转网格恢复 `Cartoon_Focus_*` 速度线、`TrailModule` 真实 `colorOverTrail` 渐变、`SubModule`（Birth/Death）、`InheritVelocityModule`、`RenderMode.None`、orbital/radial `VelocityModule`、`EffectLoop`，以及 `OldTV` / `Simple_Dissolve_Step` / `Simple_Dissolve_Smoothstep` / `UV_Offset_ab` / `Simple_Dissolve_Gradient` / `FX_TEX_Tint(_Front)` GLSL300ES 原生着色器 |
| TMP 字体 / 富文本 / UI 动效 | `src/render/tmp-text.ts`、`src/render/model.ts`、`src/render/scene.ts`、`src/ui/prefab.ts`、`src/ui/popups.ts`、`src/engine/text-motion.ts`、`src/engine/story.ts` | 还原各 `TextType` 预制体原生 `m_fontColor` 与未建别名 TMP 材质预设，移除伪描边；按 Unity `TMP_SDF-Mobile.shader` 对齐 SDF 柔化并支持 `OUTLINE_ON`/`UNDERLAY_ON`/`UNDERLAY_INNER`/`GLOW_ON`/顶点渐变与 `u`/`s`/`align`/`indent`；多卡退场队列；`PrefabView.protectTransform` 防止异步布局覆盖弹窗 Type4/Type5 与弹性按钮缩放 |
| 人物变体 / 共享 CG | `src/engine/actor-variants.ts`、`src/render/shared-cg.ts` | 逐帧 CharacterType/uid/SkinKey 路由、Sender 共享 CG 动画 |
| Movie CG / 特殊事件 | `src/render/movie.ts`、`src/engine/special-events.ts` | `CGType` 视频通道、BGMSelect、教程名、周年脚本、数值脚本 |
| 集成 / 准入 / 回归防线 | `tools/prepare-test-site.py`、`tools/verify-test-site.mjs`、`tools/verify-golden-fidelity.mjs` | 解析出的音频根、原生皮肤/动作/特效能力检查、真实 Spine 解码与 17 项视觉+行为 Golden Fidelity 门禁 |

## 资源与准入

- 研究输入：`TrickcalRevive`（1.7.0 剧情表、资源 SQLite、Spine manifest、`main_story_recovery/s1`）。
- 私有资源包：`TrickcalStoryteller-runtime-resources`。
- 运行时特效/滤镜导出：**40 / 40 全部通过运行时校验（0 拒绝）**。
- 本轮准备：2,656 候选 → **656 已准备** / 15 准备拒绝 / 1,985 排除（非剧情目录）。
- 浏览器全量准入：219 个唯一 Spine 资产解码，**654 通过** / 17 拒绝（15 准备拒绝 + 2 真实解码/能力检查）。
- 目录：**654 段**（372 `standard-story`、282 `affinity-story`）、12 个分类；`excludedFromStoryDirectory=0`。
- 报告文件：`audit/verification.json`、`audit/files-sha256.json`、`audit/admitted-replays.json`、`data/test-catalog.json`。

## 互动语音覆盖

- `HeroAffinityReaction` 的 262 个可解析皮肤组、2,659 行全部进入 `interactions.json`，覆盖 131 个 hero/NPC 单位。
- 导出 1,665 条韩语互动音频；每行按 `logicalVoicePath` 的精确路径选择，不再用“第一个同名 AudioClip”兜底。
- Kommy（10003）与 Butter（10029）的 10 条 pat/tickle/smash 语音均已有 `audioKey`。
- 仍有 274 条显式 `interaction-audio-unresolved`，包括 Youngchun 的 `Voice_Youngchun_Touch1_1/_2`、`Touch2_1/_2` 等源缺项；没有用别名或基础语音替代。

## 剩余拒绝（17）

| 原因 | 数量 | 处理 |
|---|---|---|
| 源音频缺失 | 15 | Ner/Velvet/Butter/Ed/Renewa 等源文件不存在，保持拒绝 |
| 缺移动动画 | 1 | `Serious_4` 不在对应骨骼，保持拒绝 |
| Spine 解码 | 1 | `BOdy` 区域在 atlas 中缺失（源资产内部不一致），保持拒绝 |

## 本轮修复

- 速度线与 `StretchedBillboard`：重构 `RenderMode=1` 为沿速度方向 90° 旋转 UV 的 4 顶点 `SimpleMesh`（长度跟随 `SizeOverLifetime.y`、宽度跟随 `SizeOverLifetime.x`），修正椭圆 `Circle` 发射器径向归一化；移除 `effects.ts` 的 `0.25` 缩放补丁与 `unsupported-focus-renderer` 拦截，原生恢复 `Cartoon_Focus_1/2/3` 与 `Cartoon_Focus_Filter_1/2/3`。
- 原版字体颜色与 TMP SDF：撤除 DSH 伪描边；从 `ui-layout.json` 读取各 `TextType` 真实 `m_fontColor`（修复 `TextType=3` 黑底黑字）；保留 `SystemFont_Z_Dialogue_Black`、`SystemFont_Outlined_Black` 等未建别名材质预设；对齐 `TMP_SDF-Mobile.shader` 距离空间柔化并补齐 `UNDERLAY_INNER`、`GLOW_ON`、顶点渐变与 `u/s/align/indent` 富文本。
- 对话框抖动：`bubble-motion.ts` 修正为原生 DOTween `DOShakePosition(duration=5|0.3, strength=10, vibrato=12, randomness=40, snapping=true, fadeOut=false)`，还原 12 Hz 频率。
- UI 音效缓存：`WebAudioSfxPool` 直接复用预加载音频字节并在内存单次解码为 `AudioBuffer`，连续点击按钮新增网络请求与 `blob:` 条目均为 0。
- 粒子统一与 5 个新准入战斗特效：抽离共享 `src/render/unity-particle/math.ts`；补齐 `TrailModule` 逐顶点 `colorOverTrail` 渐变、`SubModule`（Birth/Death）、`RenderMode.None`、`VelocityModule` 旋转/径向速度、`EffectLoop`，以及 `FX_Simple_Dissolve_Smoothstep`（透明变体）、`FX_UV_Offset_ab`、`FX_Simple_Dissolve_Gradient`、`FX_TEX_Tint(_Front)`（含 `_Main_Tex_Alpha=1` 红通道透明度与 `_Main_Tex_Mul` 增益，消除水花方框）；恢复 `101004003`、`101005004`、`101005005`、`101006004`、`101006008` 共 5 段，准入从 649 推进到 **654**。
- 布局与动效解耦：`PrefabView.protectTransform` 保护弹窗 Type4/Type5 入场及弹性按钮的缩放/位移不被异步布局覆盖；升级多卡退场队列；修复 `prepare-test-site.py` 解析便装 `.atlas` 分段逻辑。

## 验证

- `npm test`：**369 通过**。
- `npm run test:deployment`：Worker 26 通过 + Python 部署 12 通过（1 skip）。
- `npm run test:python`：**50 通过**（1 skip）。
- `npm run build`：通过。
- `npm run audit:publication`：通过（0 违规游戏资源）。
- `npm run verify:site -- --pack … --url http://127.0.0.1:5194/trickcal/`：`ADMITTED {"candidates":2656,"accepted":654,"rejected":17,"resourceAccepted":654,"excludedFromStoryDirectory":0}`。
- `npm run verify:fidelity -- --pack … --url http://127.0.0.1:5194/trickcal/`：**17 / 17 Golden 视觉与行为门禁通过**（含速度线、旁白 `#d4d4d4` 对比度、多种文本、12 Hz 抖动、UI 音效 0 请求、弹窗 Type5 缩放保护与新增战斗/滤镜特效）。

## 仍未证明

- Unity Noise 内核、粒子 RNG、相机/气泡 Shake RNG 序列采用确定性 Web 种子，不宣称与 Unity 内核逐字节/逐帧随机路径一致。
- 3D 战斗粒子倾斜视角与全局 Canvas 缩放未做全 654 段逐帧原机对照。
- 剩余 17 条拒绝（15 源音频缺失、1 缺动作 `Serious_4`、1 Spine atlas 缺 `BOdy`）属于原始资源/导出本身缺项，保持诚实拒绝，不以替代资源冒充。


