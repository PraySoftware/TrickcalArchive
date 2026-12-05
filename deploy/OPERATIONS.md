# 运维交接：剧情测试站

> 当前上线采用 Cloudflare Pages，详见 [PAGES.md](PAGES.md)。本文资源准入和播放验收要求继续适用；下文 Nginx 布局作为原方案记录，不用于本次发布。

目标：`https://archive.praysoftware.moe/trickcal/`（无末尾斜线应重定向）。纯静态站，无后端、账号或数据库。本次交付不包含服务器登录权限；以下由运维 agent 执行。

## 交付物与边界

- 源码：`PraySoftware/TrickcalArchive` 的 `storyteller` 分支。部署前记录实际 Git commit。
- 构建输出：`dist/`，包含目录页、`player.html`、校验探针及代码/UI标识。
- 私有资源包：维护端 `E:/Project/TrickcalStoryteller-test-resources/`，其中 `data/`、`media/` 单独安全传输，不能提交 Git。不要从服务器在线抓取游戏资源。
- 检查报告：包内 `audit/verification.json`、`audit/files-sha256.json`；后者是检查时读取的资源指纹，前者列出排除原因。报告留给运维，不映射到网站。
- 测试记录：维护端 `E:/Project/TrickcalArchive-release-tools/output/`。自动准入覆盖全部候选的依赖、语言组合、真实 Spine/图集/图片解码、动作及皮肤；浏览器演出按分类和场景抽查。它不等于所有剧情逐帧与原机对照完成。

目录仅展示 `data/test-catalog.json` 中通过准入的片段。缺失和未支持演出不得手动加进目录。人物便装是可选扩展包，本批只准备剧情原装及原装历史头像，不批量装入全部换装资源。

## 构建与校验

使用 Node.js 24，保留 package-lock.json。资源包需与代码和研究快照匹配。

```sh
git clone --branch storyteller https://github.com/PraySoftware/TrickcalArchive.git source
cd source
npm ci
npm test
STORY_BASE_PATH=/trickcal/ npm run build
```

本项目默认 base 即 `/trickcal/`；改地址必须重新构建。不要使用 Vite 开发服务或 `vite preview` 作为生产服务器。`TRICKCAL_RESOURCE_ROOT` 只用于本地开发服务，不会把外部资源复制进 dist。

维护端重新生成包的命令（Python 3.11+，仅使用标准库，不接触游戏设备）：

```sh
python tools/prepare-test-site.py --research-root /private/research --prepared-root /private/existing-pack --output /private/test-pack
TRICKCAL_RESOURCE_ROOT=/private/test-pack npm run dev
# 另一终端；需已安装 Chrome，或安装 Playwright Chromium 后使用 --channel chromium。
npm run verify:site -- --pack /private/test-pack --url http://127.0.0.1:5194/trickcal/
node tools/smoke-test-site.mjs --url http://127.0.0.1:5194/trickcal/
```

`--limit N` 可在独立输出目录试跑首批。修复规则后用 `--retry-rejected` 重试上轮拒绝项，保留已准备条目；仅适用于同一份输入快照。输入版本变更必须换新输出目录完整重建。所有文件写入输出目录，原始研究树、原资源包和线上目录不修改。首次准备还需要 `reports/complete_story_materials/` 清单、资源 SQLite、Spine manifest 和版本匹配的导出文件。该工具不是通用 APK 提取器。

准备或校验开始时先将此输出包的正式目录置空，成功后原子写入准入项；失败保持不可上架，避免旧目录指向已改写的文件。线上旧版保持在独立 release 中，不受新包失败影响。准备、校验期间停止对外服务此包，避免客户端读到混合版本。发布前始终重跑完整 verify 和 smoke，不要只依赖旧报告。

## 服务器布局

每次发布使用新目录，避免覆盖正在访问的文件：

```text
/srv/trickcal/releases/<release-id>/
  site/trickcal/           # dist 中的文件
    data -> ../../resources/data
    media -> ../../resources/media
  resources/data/          # 私有交付包的 data
  resources/media/         # 私有交付包的 media
  audit/                   # 校验报告，不公开
/srv/trickcal/current -> releases/<release-id>
```

例如在部署目录已确认后（按实际交付目录替换 source/、pack/）：

```sh
release_id=20261205-<commit>
release_dir=/srv/trickcal/releases/$release_id
mkdir -p "$release_dir/site/trickcal" "$release_dir/resources" "$release_dir/audit"
rsync -a source/dist/ "$release_dir/site/trickcal/"
rsync -a pack/data/ "$release_dir/resources/data/"
rsync -a pack/media/ "$release_dir/resources/media/"
rsync -a pack/audit/ "$release_dir/audit/"
ln -s ../../resources/data "$release_dir/site/trickcal/data"
ln -s ../../resources/media "$release_dir/site/trickcal/media"
```

由运维设置 Nginx 可读权限，不给网站进程写资源权限。保留已有证书和域名配置，把 [nginx-trickcal.conf](nginx-trickcal.conf) 合并到 `archive.praysoftware.moe` 的现有 HTTPS server 中。不要替换其他站点 location。先 `nginx -t`，成功再 reload。

静态服务器必须支持 Range（Nginx 普通静态文件默认支持）、正确 MIME、UTF-8 路径和符号链接。JSON 缺失必须 404，不能回退成 index.html。全部资源保持同源，不需要额外 CORS。

## 切换与验收

先保存 `readlink /srv/trickcal/current` 作为回滚目标。在 Linux 服务器上原子切换：

```sh
ln -s "releases/$release_id" /srv/trickcal/current.next
mv -Tf /srv/trickcal/current.next /srv/trickcal/current
curl -I https://archive.praysoftware.moe/trickcal
curl -I https://archive.praysoftware.moe/trickcal/
curl -I https://archive.praysoftware.moe/trickcal/data/test-catalog.json
curl -I https://archive.praysoftware.moe/trickcal/data/does-not-exist.json
node tools/smoke-test-site.mjs --url https://archive.praysoftware.moe/trickcal/
```

通过标准：无斜线 308；目录/JSON 200 且 MIME 正确；缺失 JSON 404；目录数量等于报告 accepted；四种浏览器语言、手动语言保存、播放/返回/后退正常；控制台无未处理异常或资源 404。另从实际清单任选 wav，用 `curl -H 'Range: bytes=0-1023' -I <完整音频URL>` 确认 206；用真实点击验证声音。浏览器可拒绝自动全屏/自动有声播放，页面仍须铺满窗口，并允许用户点击全屏/启用声音。

失败时将 current.next 指向原目标，再同样用 mv 原子回滚。不要删除旧 release，待确认无回滚需求后按保留策略清理。静态资源的旧页面可能跨发布继续请求；若维护中更新既有非哈希路径，建议在切换窗口提示用户刷新。SHA-256 命名的 pool/assets 可长期缓存，其他媒体仅短缓存，JSON/HTML 每次协商刷新。

## 常见故障

- 目录空白/准备提示：检查资源传输、data/media 链接和 test-catalog.json；dist 本身没有游戏内容。
- 所有资源 404：检查构建 base、Nginx root 和 /trickcal 末尾斜线。不要改回站点根资源路径。
- 切语言少一项：该段没有通过对应的完整语言组合；不是前端随机隐藏。
- 只有文件存在检查通过但播放失败：重新运行 verify，查看原始 Spine 解码/动作/头像错误，不能用占位资源冒充。

<sub>开发者：祈愈工造 Pray Software。游戏内容版权归属于 EPID Games。</sub>
