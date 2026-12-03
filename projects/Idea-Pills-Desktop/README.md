# Idea-Pills-Desktop

> **状态**：✅ v1 已实现（2026-12-03）｜**版本**：1.0.0
> **目标平台**：Windows 10 / 11，主适配 **2560×1440（100% 缩放）**，兼容同比例 1080P 与 2160P
> **复刻对象**：坚果 Pro 3 的闪念胶囊（`com.smartisanos.ideapills` 7.0.0）
> **规格**：[技术规格书](../../docs/specs/20261203_Idea-Pills-Desktop-v1.md) ｜ **设计**：[DESIGN-v1](docs/DESIGN-v1.md) ｜ **验收**：[验收记录](docs/20261203_验收记录_v1.md)

## 这是什么

Windows 桌面上的闪念胶囊复刻。主界面从屏幕右侧滑出并压暗桌面；胶囊可记录、编辑、提醒、加附件、搜索、过滤、批量管理；
长按 5 秒进入悬浮气泡，拖出后把 Markdown 写进剪贴板并模拟 `Ctrl+V`；语音用 DashScope 实时识别。

## 运行

```bash
cd projects/Idea-Pills-Desktop/app
npm install
npm run dev        # 开发模式
# 或
npm run build
npm start
```

首次启动后应用常驻托盘，主界面默认隐藏。可用以下方式打开：

- 双击屏幕右缘 4 px 热区；
- 托盘图标单击；
- 默认热键 `Alt+Space`（若被其它程序占用，在设置里改键）；
- 命令行 `Idea-Pills-Desktop.exe --toggle`（开发环境为 `electron . --toggle`）。

## 验证

```bash
npm test           # 49 条单元/集成测试
npm run typecheck  # TypeScript 检查
npm run build      # 生产构建到 out/
```

## 目录

```
app/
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

## 已知限制

- 本机 `Alt+Space` 可能被其它程序占用；应用不会因此退出，设置页会提示冲突。
- 未生成安装包；开机自启需在打包版本中验证。
- Windows 10 的模糊叠层降级为纯色。
- 以管理员权限运行的窗口可能拒绝模拟粘贴；剪贴板内容会保留。
