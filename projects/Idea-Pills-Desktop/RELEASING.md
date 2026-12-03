# 发布说明（Idea-Pills-Desktop）

> **版本**：v0.1.0 ｜ **更新日期**：2026-12-03 ｜ **状态**：✅ 首次发布
> **分支**：`release/idea-pills-desktop`（长期维护）｜**标签格式**：`idea-pills-desktop-vX.Y.Z`

## 1 · 分支模型

- `main` 仍是 Smartisan Powertoys 主线，不承载本桌面应用。
- 构建时使用本地 `node_modules/electron/dist`（`electronDist`），避免重复下载；
  `CSC_IDENTITY_AUTO_DISCOVERY=false` 跳过未配置的签名。
- `feat/idea-pills-desktop-v1` 是 v1 功能实现分支，保留作历史。
- `release/idea-pills-desktop` 是本应用的长期发布分支。后续修复与新版本直接在此分支提交；
  功能开发可另开分支后并入该分支。
- 每个发布版在该分支打标签：`idea-pills-desktop-v0.1.0`。

## 2 · 版本号

修改 `app/package.json` 的 `version`，并同步 `package-lock.json`：

```bash
cd app
npm version 0.1.1 --no-git-tag-version
npm install --package-lock-only --ignore-scripts
```

## 3 · 构建发布版

```bash
cd app
npm ci
npm test
npm run typecheck
npm run dist:win
```

产物在 `app/release/`：

| 文件 | 用途 |
|---|---|
| `IdeaPillsDesktop-0.1.0-setup.exe` | NSIS 安装版，写入开始菜单与桌面快捷方式 |
| `IdeaPillsDesktop-0.1.0-portable.exe` | 单文件便携版，双击即运行 |
| `win-unpacked/IdeaPillsDesktop.exe` | 未打包目录，供调试 |

发布版入口都是 `IdeaPillsDesktop.exe`。命令行参数仍为 `--toggle` / `--record`。

## 4 · 源码包

源码包从标签导出，不带 `node_modules`、`out`、`release`：

```bash
git archive --format=zip --prefix=IdeaPillsDesktop-0.1.0-source/ \
  -o app/release/IdeaPillsDesktop-0.1.0-source.zip \
  idea-pills-desktop-v0.1.0 projects/Idea-Pills-Desktop
```

## 5 · 发布到 GitHub

```bash
cd app/release
Get-FileHash *.exe,*.zip -Algorithm SHA256 | ForEach-Object { "$($_.Hash)  $([IO.Path]::GetFileName($_.Path))" } > SHA256SUMS.txt
gh release create idea-pills-desktop-v0.1.0 \
  --target release/idea-pills-desktop \
  --title "Idea-Pills-Desktop v0.1.0" \
  --notes-file ../../docs/20261203_发布说明_v0.1.0.md \
  --latest \
  IdeaPillsDesktop-0.1.0-setup.exe \
  IdeaPillsDesktop-0.1.0-portable.exe \
  IdeaPillsDesktop-0.1.0-source.zip \
  SHA256SUMS.txt
```

发布后用匿名请求核对：`/releases/latest` 返回 `v0.1.0`、`prerelease=false`；
各附件 `state=uploaded`，服务端 `digest` 与本地 SHA256 一致；下载地址返回 200。

## 6 · 本机上传坑（2026-12-03 实测）

`gh release create` 上传 100 MB 级 exe 时在本机会卡住；小文件能上传。
可行流程是先建草稿发布，再用 `curl --http1.1` 逐个上传，最后发布：

```bash
gh release create idea-pills-desktop-v0.1.0 --draft --target release/idea-pills-desktop --title "Idea-Pills-Desktop v0.1.0" --notes-file ../../docs/20261203_发布说明_v0.1.0.md
$id = gh release view idea-pills-desktop-v0.1.0 --json databaseId --jq .databaseId
$tok = gh auth token
curl.exe -# --http1.1 -X POST -H "Authorization: token $tok" -H "Content-Type: application/octet-stream" `
  --data-binary "@IdeaPillsDesktop-0.1.0-setup.exe" `
  "https://uploads.github.com/repos/DionysusDWI/Smartisan-Powertoys/releases/$id/assets?name=IdeaPillsDesktop-0.1.0-setup.exe"
gh release edit idea-pills-desktop-v0.1.0 --draft=false --latest
```

## 7 · 图标来源

安装包、窗口和托盘使用闪念胶囊原版启动图标：
`vendor/flashpill-xiaomi/FlashPill_dev/src/res/drawable-xxhdpi/sara.png`（192×192）。
生成文件在 `app/build/icon.ico`、`app/build/icon.png`；源码包包含这些文件。
