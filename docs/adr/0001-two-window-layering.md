# ADR-0001：用双窗口 + SetWindowPos 强制排序实现「叠层在面板下、在其它窗口上」

- **状态**：已接受（2026-12-03）
- **决策者**：用户 + 主 agent
- **相关**：[DESIGN-v1](../../projects/Idea-Pills-Desktop/docs/DESIGN-v1.md) §5

## 背景

需求要求：背景叠层的图层**低于主界面、高于其它所有窗口**，且叠层是深灰半透明、边缘羽化。

Electron 的 `win.setAlwaysOnTop(flag, level)` 在 Windows 上只有两种效果：压到任务栏下方，或压到任务栏上方。
源码实测（`shell/browser/native_window_views.cc` 的 `SetAlwaysOnTop`）：`level` 只写入 `behind_task_bar_`，
不产生多个 z 带；所有置顶窗口都是 `HWND_TOPMOST`，相对顺序由**创建/激活顺序**决定。

## 决策

用**两个独立窗口**：

1. `scrim`：全屏、置顶、`WS_EX_TRANSPARENT`（点击穿透），只画暗层。
2. `panel`：右侧面板、置顶、可交互。

顺序保证：两个窗口显示后，用 FFI（`koffi`）调用
`SetWindowPos(hwndScrim, hwndPanel, 0,0,0,0, SWP_NOMOVE|SWP_NOSIZE|SWP_NOACTIVATE)`
把 scrim 插到 panel 之下；panel 每次 show 后重新断言一次。

## 后果

- 正：z 序确定，不受激活顺序影响；叠层没有鼠标拦截问题，不需要「按光标位置切换穿透」的状态机。
- 正：叠层可以独立做羽化/模糊，不挤压面板 DOM。
- 负：引入原生调用（koffi + user32），打包与签名需额外验证。
- 负：两窗口的显示/隐藏必须由主进程统一调度，否则会出现闪烁。

## 备选方案

| 方案 | 否决理由 |
|---|---|
| 单窗口双层 DOM | 叠层区域必须按光标位置动态切换 `setIgnoreMouseEvents`，会有一帧延迟，且与「拖出时主界面整体滑出」的时序冲突 |
| 只用一个置顶窗口、叠层与面板同窗口 | 同上；无法让叠层覆盖任务栏之外的其它窗口同时保持面板在上 |
| 用 `level` 区分 z 带 | Windows 上不存在该语义（见背景） |
