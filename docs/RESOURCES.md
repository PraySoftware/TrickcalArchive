# 本地资源

## 仓库与资源包分开

本仓库不提供游戏资源，也不提供资源下载 API。源码中的文件名、URL 字段、骨骼能力检测及渲染算法是运行合同，不代表对应资产已经包含在 Git 中。使用者需要另行准备与当前数据版本匹配的本地导出包。

开发者：祈愈工造 Pray Software。游戏版权：EPID Games。可提交的界面图片以根目录 `ui-assets.json` 为准，不能因为文件扩展名是 PNG 就把人物图集或 CG 当作 UI 图片。

## 导入已经准备好的目录

剧情包结构：

```text
prepared-pack/
  public/                 # 也可以省略 public 这一层
    data/
      loading-screen.json
      catalog.json
      manifest.json
      ui-layout.json
      chapters/<chapterUid>.json
      locales/{zh-CN,zh-TW,en,ja}.json
      tables/...
      ...                 # 完整必需清单见 resource-contract.json
    media/                # 原图片、骨骼、图集、音频、字体等本地文件
  evidence/               # 可选：仅供依赖原始验收数据的测试
```

必需的启动 JSON 清单由 [`resource-contract.json`](../resource-contract.json) 维护，包括加载页、四种本地化、字体数据、UI 动画、弹窗、互动和滤镜定义。只给出 catalog 或章节正文并不足以启动完整回放器。catalog 中每个章节 UID 必须有对应 chapters 文件，章节内的 episode UID、event UID 与所属关系必须一致。

独立 `player.html` 无 `episode` 参数时选择 `101001001`。如果资源包没有这一篇，应显式使用 `?episode=<catalog中已准备的篇章UID>`。检查工具会提示这一点；不会用别的章节标题替代缺失正文。

```sh
npm run assets:import -- /path/to/prepared-pack
npm run assets:check
```

导入会合并允许的资源目录，并覆盖同名文件；不会删除旧文件。需要切换完全不同版本时，建议使用新的独立克隆目录，避免遗留文件混入。工具拒绝符号链接，源目录与目标 public 目录必须分离。可选 evidence 复制到被 Git 忽略的 `docs/evidence`，不会进入发布提交。

`assets:check` 检查必需 JSON、关键字段、引用文件及 atlas 页面是否存在。它严格解析整个 data 目录；旧版导出中包含 Infinity／NaN 的非标准 JSON 或无用遗留文件也会报错，应由资源包维护者核实并重新导出。它不代表逐帧视觉一致，也不替代骨骼二进制解码、真实音频与原机对照。游戏数据版本、Spine 版本、原 Unity 导入 scale 和原字体数据必须匹配，不能靠随意换名字或比例修复不匹配的资源。

## 可选：维护者导出工具

`tools/prepare_*.py` 保留了针对现有研究导出树的准备逻辑。它们不是通用“丢入任意 APK 即可运行”的提取器。输入通常包括：

- 外部研究目录的 `reports/resource_catalog.sqlite`（包含 resources、输出路径及 Unity 对象标识）。
- `reports/spine_manifest.json`、对应已导出的二进制／图片，以及设备快照 bundle。
- `reports/story_research/device_current/decoded/tables` 和 normalized 数据。
- 部分界面、字体、加载页或动画所需的额外验证产物，以及匹配版本的 APK。
- 特定准备步骤所需的已连接设备只读 ADB 访问。

这些研究产物没有包含在此仓库；只有原始 APK／bundle 而没有相应索引和探测结果，不能直接复用完整导出流程。常规用户优先导入已准备的资源包。

安装导出依赖：

```sh
python -m pip install -r requirements-assets.txt
```

准备器读取进程环境变量（`.env.example` 只是参考，不会自动加载）；支持 `--source-root` 的脚本以显式命令行参数为准：

| 变量 | 含义 | 默认 |
|---|---|---|
| `TRICKCAL_RESEARCH_ROOT` | 外部研究导出树根目录 | `../TrickcalRevive` |
| `TRICKCAL_STORY_ROOT` | 已准备剧情项目根目录，音乐导出会复用其只读素材 | `../TrickcalStoryteller` |
| `TRICKCAL_ADB` | adb 可执行文件或绝对路径 | `adb` |
| `TRICKCAL_ADB_SERIAL` | 明确指定的设备序号 | 空；ADB 步骤需自行设置 |

PowerShell 示例：

```powershell
$env:TRICKCAL_RESEARCH_ROOT = 'D:/Research/Trickcal'
$env:TRICKCAL_ADB = 'D:/Android/platform-tools/adb.exe'
$env:TRICKCAL_ADB_SERIAL = '<你的设备序号>'
```

原剧情流水线的主要步骤（每一步都要求对应的外部验证产物）：

```sh
python tools/prepare_assets.py
python tools/prepare_languages.py
python tools/prepare_popups.py
python tools/prepare_loading.py
python tools/prepare_costumes.py
```

换装准备器也会从 `TRICKCAL_STORY_ROOT/docs/evidence/costumes.json` 查找先前读取过的设备 bundle。它核对原版三张换装表的 SHA-256 和每个 bundle 的设备摘要。对于已经发布的包，若骨骼、图集、肖像和音频都在包内，可以单独恢复缺失服装的目录条目。例如下列命令把奈尔 1000604 的修正版目录写入独立输出目录。开发预览使用该目录的 `data/costumes/10006.json` 和原发布包的媒体。

```sh
python tools/restore_costume_catalog.py --skin 1000604 --prepared PATH_TO_PREPARED_STORY --research PATH_TO_RESEARCH --pack RELEASE/pack --mp3-cache RELEASE/_mp3_cache --output CORRECTED_PACK
```

原版 WAV 已转码时，工具按 WAV 的 SHA-256 查找缓存，并核对发布 MP3 的字节。带独立特效定义的衣装需通过完整换装准备器导出。

其余字体、UI 动画、特效、标题和互动步骤按各 prepare 脚本的说明执行。`prepare_story_chapter.py --chapter <UID>` 仅增量准备指定章节，缺正文会停止，不生成伪回放。准备后必须执行 assets:check，并用实际 browser 验收，而不能把所有 prepare 脚本当作不分顺序的批处理。

## 批量测试目录

从运行时仓库执行 `npm run test:assets -- /path/to/pack` 可直接验收外部包。测试会同时对齐工作目录和模块相对路径，开发用的 `public/` 可以保留自己的素材。

批量包中的人物互动使用共享 `data/interactions.json`。打包器会保留原语音行对应的日语资源，缺少首选语言时，播放器查询另一语言。已有国服 1.7.0 发布包若只保存了通用韩语索引，可以用下面的命令从同包衣装目录恢复已有日语绑定。输出应写入工作副本。

```sh
python tools/restore-interaction-locales.py /path/to/source/pack /path/to/copy/pack/data/interactions.json
```

新目录入口按 `data/test-catalog.json` 准入清单展示剧情。批量包使用 `data/entries/<episodeUid>/{manifest,catalog}.json` 隔离每段资源，媒体按 SHA-256 存在 `media/pool/`；相同字节只存一份。开发时可用进程环境变量 `TRICKCAL_RESOURCE_ROOT` 指向外部包，无须导入 public。详细准备、解码检查和部署流程见 [运维交接](../deploy/OPERATIONS.md)。
