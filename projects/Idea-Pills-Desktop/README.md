# Idea-Pills-Desktop

> **状态**：✅ v0.1.0 已发布（2026-12-03）｜**版本**：0.1.0
> **目标平台**：Windows 10 / 11，主适配 **2560×1440（100% 缩放）**，兼容同比例 1080P 与 2160P
> **复刻对象**：坚果 Pro 3 的闪念胶囊（`com.smartisanos.ideapills` 7.0.0）
> **规格**：[技术规格书](../../docs/specs/20261203_Idea-Pills-Desktop-v1.md) ｜ **设计**：[DESIGN-v1](docs/DESIGN-v1.md) ｜ **验收**：[验收记录](docs/20261203_验收记录_v1.md) ｜ **发布**：[RELEASING](RELEASING.md)

## 这是什么

Windows 桌面上的闪念胶囊复刻。主界面从屏幕右侧滑出并压暗桌面；胶囊可记录、编辑、提醒、加附件、搜索、过滤、批量管理；
长按 5 秒进入悬浮气泡，拖出后把 Markdown 写进剪贴板并模拟 `Ctrl+V`；语音用 DashScope 实时识别。

## 下载与安装

发布页：<https://github.com/DionysusDWI/Smartisan-Powertoys/releases/tag/idea-pills-desktop-v0.1.0>

| 文件 | 用途 |
|---|---|
| `IdeaPillsDesktop-0.1.0-setup.exe` | 安装版，创建开始菜单与桌面快捷方式 |
| `IdeaPillsDesktop-0.1.0-portable.exe` | 单文件便携版，双击运行 |
| `IdeaPillsDesktop-0.1.0-source.zip` | 源码包，不含 `node_modules` 与构建产物 |

安装版默认安装到当前用户目录，适合普通使用；便携版适合临时试用。安装包未签名，Windows 可能显示 SmartScreen 提示。

## 从源码运行

```bash
cd projects/Idea-Pills-Desktop/app
npm ci
npm run dev        # 开发模式
# 或
npm run build
npm start
```

首次启动后应用常驻托盘，主界面默认隐藏。可用以下方式打开：

- 双击屏幕右缘 4 px 热区；
- 托盘图标单击；
- 默认热键 `Alt+Space`（若被其它程序占用，在设置里改键）；
- 命令行 `IdeaPillsDesktop.exe --toggle`（源码环境为 `electron . --toggle`）。

## 验证

```bash
npm test           # 49 条单元/集成测试
npm run typecheck  # TypeScript 检查
npm run build      # 生产构建到 out/
npm run dist:win   # 生成安装版与便携版到 release/
```

## 目录

```
app/
├─ build/           # 原版图标：icon.png / icon.ico / tray-32.png
├─ src/core/        # 纯函数与模型：几何、载荷、排序、搜索、回收站、状态机、长按、拖出
├─ src/adapters/    # SQLite 持久化
├─ src/main/        # Electron 主进程：窗口、托盘、热键、IPC、语音、提醒
├─ src/preload/     # contextBridge 接口
├─ src/renderer/    # React 界面：面板、设置、录音、气泡、叠层、热区
└─ tests/           # Vitest
```

## 数据

默认目录：`%APPDATA%\IdeaPillsDesktop\`

```
data.db                 # SQLite：capsules / attachments / settings
capsules/<id>/          # 该胶囊的附件副本
exports/                # 导出的 .ics
```

附件保存为文件副本，数据库存相对路径；复制与分享使用 `file:///` 引用地址。删除胶囊为软删除，30 天后启动时清理。

## 图标来源

安装包、窗口与托盘使用闪念胶囊原版启动图标：
`vendor/flashpill-xiaomi/FlashPill_dev/src/res/drawable-xxhdpi/sara.png`。
图标是 Smartisan 原版资产，仅用于个人复刻学习。

## 已知限制

- `Alt+Space` 可能被系统菜单或其它程序占用；应用不会因此退出，设置页会显示“当前热键不可用”。
- 安装包未签名，SmartScreen 可能拦截首次运行。
- 以管理员权限运行的窗口可能拒绝模拟粘贴；剪贴板内容会保留。
- Windows 10 的模糊叠层降级为纯色。
