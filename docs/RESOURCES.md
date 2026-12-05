# 本地资源

## 仓库与资源包分开

本仓库不提供游戏资源，也不提供资源下载 API。源码中的文件名、URL 字段、骨骼能力检测及渲染算法是运行合同，不代表对应资产已经包含在 Git 中。使用者需要另行准备与当前数据版本匹配的本地导出包。

开发者：祈愈工造 Pray Software。游戏版权：EPID Games。可提交的界面图片以根目录 `ui-assets.json` 为准，不能因为文件扩展名是 PNG 就把人物图集或 CG 当作 UI 图片。

## 导入已经准备好的目录

音乐包结构：

```text
prepared-pack/
  public/                  # 也可以省略 public 这一层
    data/
      library.json
      characters/index.json
      characters/<unitId>.json
      interaction-audio.json
      interactions/...     # 互动粒子运行定义
    assets/
      music/...
      backgrounds/...
      fonts/...
      ambient/...
      characters/...
      interaction-audio/...
    media/...               # 互动特效的原纹理
  evidence/                 # 可选：资源来源验收元数据
    music-names.json
```

`library.json` 必须有非空 tracks 和 backgrounds，不能用空数组占位。Track、背景和人物格式见 [API](API.md)。人物目录、语音和特效按使用场景加载；未准备相应资源就不能使用那些能力。原版字体及场景特效贴图也不随仓库发布。

```sh
npm run assets:import -- /path/to/prepared-pack
npm run assets:check
```

导入会合并允许的资源目录，并覆盖同名文件；不会删除旧文件。需要切换完全不同版本时，建议使用新的独立克隆目录，避免遗留文件混入。工具拒绝符号链接，源目录与目标 public 目录必须分离。可选 evidence 复制到被 Git 忽略的 `docs/evidence`，不会进入发布提交。

`assets:check` 检查必需 JSON、关键字段、引用文件及 atlas 页面是否存在。它不代表逐帧视觉一致，也不替代骨骼二进制解码、真实音频与原机对照。游戏数据版本、Spine 版本、原 Unity 导入 scale 和原字体数据必须匹配，不能靠随意换名字或比例修复不匹配的资源。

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

准备器读取进程环境变量（`.env.example` 只是参考，不会自动加载）：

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

音乐导出提供三个命令组：

```sh
npm run prepare:assets       # 曲库、背景、字体、场景粒子贴图
npm run prepare:names        # 原唱片表中的显示名
npm run prepare:characters   # 人物、便装和对应互动音频
```

这些命令依赖上面列出的外部研究目录；场景及部分 UI 导出还要求 TRICKCAL_STORY_ROOT 指向已准备的剧情项目。生成的媒体和游戏表仍是本地私有资源，不允许通过提交 public/data 或 docs 证据文件把它们上传。
