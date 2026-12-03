# ADR-0003：华硕 M 键通过 G-Helper 的「自定义设置」命令行转发接入

- **状态**：已接受（2026-12-03）
- **决策者**：用户（提出 M 键需求）+ 主 agent（源码核实）
- **相关**：[DESIGN-v1 §18](../../projects/Idea-Pills-Desktop/docs/DESIGN-v1.md)

## 背景

用户希望热键可选本机华硕功能键（M1–M4、FN+F4）。这些键由 EC 固件产生，G-Helper 通过向 EC 写 opcode
改变其行为；G-Helper 界面上没有「打开某应用」的绑定项，只有一个 action 文本框。

## 事实（源码核实，2026-12-03）

- `InputDispatcher.CustomKey(name)` 读取配置 `<name>_custom`，交给 `RunKeyCommand`。
- `RunKeyCommand` 先尝试把字符串解析为 1–4 个十六进制键码：解析成功则**模拟按键**；失败则调用
  `LaunchProcess(command)` → `RestrictedProcessHelper.RunAsRestrictedUser(command)` → `cmd.exe /C <命令>`，
  以当前 shell 用户（**非提权**）运行。
- 本机 `%APPDATA%\GHelper\config.json` 已有 `"m3": "custom"`、`"fnf4": "custom"`，action 为空。

## 决策

1. 不自行复刻 ASUS ACPI/HID 协议，**依赖 G-Helper** 作为 M 键的事件源与转发器。
2. 本应用提供命令行入口 `--toggle` / `--record`，并在设置面板给出**可复制的一行命令**：
   `"C:\Program Files\IdeaPillsDesktop\IdeaPillsDesktop.exe" --toggle`。
3. 本应用实现**单实例 + 命名管道 IPC**：G-Helper 每次按键都会新起进程，第二个实例必须把参数转给
   已运行实例后立即退出。

## 后果

- 正：零驱动、零 EC 操作，M 键可用；G-Helper 已在本机常驻。
- 正：G-Helper 以非提权启动本应用，`SendInput` 不会被 UIPI 拦。
- 负：**强外部依赖**。G-Helper 未运行或未安装时 M 键退回固件默认功能。
- 负：配置需用户手动填一次；v1 不自动改写 G-Helper 的 `config.json`（跨进程写有覆盖风险）。
- 负：命令经 `cmd.exe /C` 解释，安装路径不得含 `&`、`^` 等 cmd 元字符。

## 备选方案

| 方案 | 否决理由 |
|---|---|
| 自行监听 ASUS ACPI/WMI 事件 | 需复刻 `AsusACPI.DeviceInit` 与订阅，且与 G-Helper 争抢同一事件源 |
| 自行向 EC 写 opcode | 需复刻 `AsusHid` 协议与 `MKeyControl`，冲突与变砖风险高 |
| 监听默认键码 | M1/M2 是音量键、M4 是 ROG 键，会与系统功能冲突 |
