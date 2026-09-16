#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
★★ **AU · 网络速率差分的反例套件**（`NetRate.kt` 的守门脚本）

```bash
python scripts/verify_net_rate.py              # 必须 exit 0
python scripts/verify_net_rate.py --teeth      # ★ 有牙证伪：摘掉每条守卫 ⇒ 必须红
python scripts/verify_net_rate.py --json
```

## ⚠️⚠️ 本脚本是【镜像】，不是产品 —— 这个缺口必须留在报告里

本仓库的既有纪律（见 `run_bkl_tests.py` 头注）明确说过：

> 把 Kotlin **翻译**成 Python 再测，等于**第三次重写**：测的是我的翻译，不是产品。

⇒ 所以本脚本**不冒充**"产品已被执行"。它做两件**它真能证明**的事：

| # | 做了什么 | 强度 |
|---|---|---|
| **①** | ★★ **从 `NetRate.kt` 真源码里抽出门限与字面量**（`maxStepMs` 默认值、`UNKNOWN`、格式分界），<br>并在跑之前**断言抽到了** —— 抽不到就红，**绝不静默用默认值** | 强：源改动会**立刻**反映到用例 |
| **②** | 四条**反例**的差分语义（首拍／回绕／时刻倒退／不支持） | 中：镜像语义 |
| **③** | Kotlin 源码里的 **`sample()` 守卫顺序**与本文档所称一致 | 中：结构性 |

⛔ **本脚本不能证明**：Android 侧 `TrafficStats` 的真实取值、`netstat` 口径、真机上的刷新。
那些只有 **AU6 真机实测**能证明（判据 AU-P2/P3）—— 见 `.paper/plans/AU-三合一状态卡片.md` §5。

★ 之所以还值得做：这四条反例的**错误形态全都"看起来正常"**
（首拍给 `0 B/s` 会被读成"没有流量"；回绕给负数会被读成"上行变下载"）
⇒ 它们**必须在没有设备的时候就被钉死**。

## 判据（`--teeth`）

每条守卫摘掉后，**必须有对应用例转红**。若摘掉仍全绿 ⇒ 说明用例**没盯着那条守卫**
（"全绿"只证明脚本能跑通）。
"""

import argparse
import json
import os
import re
import sys

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

WS = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NET_RATE_KT = os.path.join(
    WS, "projects", "mode-launcher", "src", "mod-tntgo-status",
    "src", "main", "java", "com", "shware", "mode", "mod", "tntgo", "NetRate.kt",
)


# --------------------------------------------------------------------------- 抽取

class ExtractError(Exception):
    pass


def read_source(path=NET_RATE_KT):
    if not os.path.isfile(path):
        raise ExtractError(f"找不到源码：{path}")
    with open(path, "r", encoding="utf-8") as f:
        return f.read()


def parse_limits(src):
    """
    ★ 从**真源码**里抽门限。抽不到 ⇒ 抛异常（**不**退回默认值）。

    这是本脚本与"镜像乱写一气"的分界线：默认值就写在 Kotlin 的参数列表里，
    改 Kotlin 而忘了改脚本 ⇒ 这里直接红。
    """
    out = {}

    m = re.search(r"class\s+NetRate\s*\(\s*private\s+val\s+maxStepMs\s*:\s*Long\s*=\s*([0-9_]+)L?",
                  src)
    if not m:
        raise ExtractError("抽不到 maxStepMs 的默认值（NetRate 主构造器签名变了？）")
    out["maxStepMs"] = int(m.group(1).replace("_", ""))

    m = re.search(r'const\s+val\s+UNKNOWN\s*=\s*"([^"]*)"', src)
    if not m:
        raise ExtractError("抽不到 UNKNOWN 字面量")
    out["UNKNOWN"] = m.group(1)

    m = re.search(r"const\s+val\s+UNSUPPORTED\s*=\s*(-?[0-9_]+)L?", src)
    if not m:
        raise ExtractError("抽不到 UNSUPPORTED 字面量")
    out["UNSUPPORTED"] = int(m.group(1).replace("_", ""))

    # 格式分界：★ 必须锚在 **K 档那一行**（`bps < 1_000L -> "${bps} B/s"`），
    #   否则会先撞上函数最前面的负数兜底 `bps < 0L -> UNKNOWN` ——
    #   2026-09-16 首跑就是被它骗了（抽到 0，于是所有用例按"全是 K 档"算）。
    m = re.search(r'bps\s*<=\s*([0-9_]+)L?\s*->\s*"\$\{bps\}\s*B/s"', src)
    if not m:
        raise ExtractError("抽不到字节档的格式分界（bps <= N -> \"${bps} B/s\"）")
    out["fmtByteMax"] = int(m.group(1).replace("_", ""))

    if "1L shl 20" not in src:
        raise ExtractError("抽不到 K/M 分界（1L shl 20）")
    out["fmtKiloMax"] = 1 << 20

    m = re.search(r"const\s+val\s+REFRESH_MS\s*=\s*([0-9_]+)L?", src)
    if not m:
        raise ExtractError("抽不到 REFRESH_MS（刷新节拍常量）")
    out["refreshMs"] = int(m.group(1).replace("_", ""))

    m = re.search(r"const\s+val\s+REFRESH_MIN_MS\s*=\s*([0-9_]+)L?", src)
    if not m:
        raise ExtractError("抽不到 REFRESH_MIN_MS")
    out["refreshMinMs"] = int(m.group(1).replace("_", ""))

    m = re.search(r"const\s+val\s+REFRESH_MAX_MS\s*=\s*([0-9_]+)L?", src)
    if not m:
        raise ExtractError("抽不到 REFRESH_MAX_MS")
    out["refreshMaxMs"] = int(m.group(1).replace("_", ""))

    return out


def parse_guard_order(src):
    """
    抽 `sample()` 里的守卫顺序（只取注释标记行，它们是本文件刻意写下的锚点）。

    ★ 顺序**本身**就是设计：先判回绕再判 dt，是因为回绕时 dt 可能为负，
      两条都会命中，而**先重设基准**才是对的。
    """
    order = []
    anchors = [
        ("accept", r"if\s*\(!accept\(rx\)\s*\|\|\s*!accept\(tx\)\)"),
        ("noPrev", r"if\s*\(!hasPrev\)"),
        ("wraparound", r"if\s*\(rx\s*<\s*prevRx\s*\|\|\s*tx\s*<\s*prevTx\)"),
        ("dtNonPositive", r"if\s*\(dt\s*<=\s*0L\)"),
        ("tooLong", r"if\s*\(dt\s*>\s*maxStepMs\)"),
    ]
    for name, pat in anchors:
        m = re.search(pat, src)
        if not m:
            raise ExtractError(f"sample() 里抽不到守卫「{name}」（模式 {pat}）")
        order.append((name, m.start()))
    order.sort(key=lambda t: t[1])
    return [n for n, _ in order]


# --------------------------------------------------------------------------- 镜像

class Mirror:
    """
    `NetRate.sample()` 的逐句镜像。★ 门限**全部**来自 [parse_limits]，
    本类里**不写任何**魔数 —— 否则就是"各写一遍"。
    """

    def __init__(self, limits, teeth=()):
        self.max_step = limits["maxStepMs"]
        self.unknown = limits["UNKNOWN"]
        self.teeth = set(teeth)
        self.reset()

    def reset(self):
        self.prev_rx = 0
        self.prev_tx = 0
        self.prev_at = 0
        self.has_prev = False

    def sample(self, rx, tx, at):
        # ① 不支持 / 负读数
        if rx < 0 or tx < 0:
            return None
        # ② 首拍
        if not self.has_prev:
            self._rebase(rx, tx, at)
            if "first" in self.teeth:
                return (0, 0)          # ★ 摘掉守卫：伪装成"没有流量"
            return None
        dt = at - self.prev_at
        # ③ 回绕 / 重启
        if rx < self.prev_rx or tx < self.prev_tx:
            self._rebase(rx, tx, at)
            if "wrap" in self.teeth:
                return ((rx - self.prev_rx) * 1000 // dt if dt else 0, 0)
            return None
        # ④ 时刻相同/倒退
        if dt <= 0:
            if "dt" in self.teeth:
                return (0, 0)          # ★ 摘掉守卫：除零被吞成 0
            # ★★ 产品在这里是 `rebase(...)` 再 `return null`（2026-09-16 修）
            #    —— 镜像我一开始也写错了（只 return，不 rebase），
            #    于是镜像与产品**一起错**、用例却报红 ⇒ 正是这条用例把它逼出来的。
            self._rebase(rx, tx, at)
            return None
        # ⑤ 间隔过大
        if dt > self.max_step:
            self._rebase(rx, tx, at)
            if "long" in self.teeth:
                pass                    # ★ 摘掉守卫：继续往下算
            else:
                return None
        out = ((rx - self.prev_rx) * 1000 // dt, (tx - self.prev_tx) * 1000 // dt)
        self._rebase(rx, tx, at)
        return out

    def _rebase(self, rx, tx, at):
        self.prev_rx, self.prev_tx, self.prev_at, self.has_prev = rx, tx, at, True

    def format(self, bps, limits):
        if bps < 0:
            return self.unknown
        if bps <= limits["fmtByteMax"]:
            return f"{bps} B/s"
        if bps < limits["fmtKiloMax"]:
            return f"{bps / 1024.0:.1f}K/s"
        return f"{bps / 1048576.0:.1f}M/s"

    def format_both(self, r, limits):
        if r is None:
            return f"{self.unknown} {self.unknown}"
        return f"↓{self.format(r[0], limits)}  ↑{self.format(r[1], limits)}"


# --------------------------------------------------------------------------- 用例

def build_cases(limits):
    """
    每条用例：`(名字, 反例类别, 喂入序列, 期望)`。
    `期望` 是 `sample()` 逐拍返回值的列表（`None` 表示"不产出速率"）。
    """
    return [
        (
            "① 首拍不产出（⛔ 不许是 0）",
            "first",
            [("s", 1000, 2000, 0), ("s", 1100, 2100, 1000)],
            [None, (100, 100)],
        ),
        (
            "① 首拍后按 1 s 节拍 → 正速率",
            None,
            [("s", 0, 0, 0), ("s", 3000, 600, 1000)],
            [None, (3000, 600)],
        ),
        (
            "② 计数器回绕 → 本拍不产出，且**基准被重设**",
            "wrap",
            [("s", 900000, 800000, 0), ("s", 500, 300, 1000), ("s", 1500, 1300, 2000)],
            [None, None, (1000, 1000)],
        ),
        (
            "② 设备重启（回到 0）→ 不产出负数",
            "wrap",
            [("s", 5000, 5000, 0), ("s", 0, 0, 1000)],
            [None, None],
        ),
        (
            "③ 时刻倒退 → 不产出（但**时刻基准要重设**）",
            "dt",
            [("s", 0, 0, 100000), ("s", 9000, 900, 50000), ("s", 12000, 1200, 55000)],
            [None, None, (600, 60)],
        ),
        (
            "③ 时刻相同（dt=0）→ 不产出",
            "dt",
            [("s", 0, 0, 1000), ("s", 500, 50, 1000)],
            [None, None],
        ),
        (
            "④ 计数器不支持（UNSUPPORTED = -1）→ 整拍作废",
            None,
            [("s", -1, 0, 0), ("s", 1000, 100, 1000)],
            [None, None],
        ),
        (
            "⑤ 间隔 6 s > maxStep(5 s) → 不产出，随后按真实间隔重新起算",
            "long",
            [("s", 0, 0, 0), ("s", 999999, 99999, 6000), ("s", 1000999, 100999, 9000)],
            [None, None, (333, 333)],
        ),
        (
            "⑥ 只下载：↑ 必须是 0（不是负、不是空）",
            None,
            [("s", 0, 5000, 0), ("s", 1048576, 5000, 1000)],
            [None, (1048576, 0)],
        ),
        (
            "⑥ 只上传：↓ 必须是 0",
            None,
            [("s", 5000, 0, 0), ("s", 5000, 1048576, 1000)],
            [None, (0, 1048576)],
        ),
    ]


def format_cases(limits):
    return [
        ("0 B/s", 0, "0 B/s"),
        ("999 B/s", 999, "999 B/s"),
        # ★ 边界：byte 档上界是 1000 ⇒ 1000 仍走字节档（1024 才进 K 档）
        ("1000 B/s 仍在字节档", 1000, "1000 B/s"),
        ("1024 B/s 进 K 档", 1024, "1.0K/s"),
        ("1.5K/s", 1536, "1.5K/s"),
        ("1 MiB/s → M", 1 << 20, "1.0M/s"),
        ("3.5 MiB/s", int(3.5 * (1 << 20)), "3.5M/s"),
        ("负数 → —", -5, None),  # 期望用 limits["UNKNOWN"] 填
    ]


# --------------------------------------------------------------------------- 主流程

def run(teeth=()):
    problems = []
    checks = 0

    src = read_source()
    try:
        limits = parse_limits(src)
        order = parse_guard_order(src)
    except ExtractError as e:
        return {"ok": False, "problems": [f"抽取失败：{e}"], "checks": 0,
                "limits": None, "order": None}

    # ---- ① 抽取本身要"看得见"
    checks += 5
    if limits["maxStepMs"] != 5000:
        problems.append(f"maxStepMs 抽到 {limits['maxStepMs']}（AU 计划 §3.2 定的是 5000）")

    # ---- ★★ 刷新节拍必须落在用户规定的 300–1000 ms 窗口内（2026-09-16 规定）
    checks += 2
    if not (limits["refreshMinMs"] <= limits["refreshMs"] <= limits["refreshMaxMs"]):
        problems.append(
            f"REFRESH_MS={limits['refreshMs']} 落在规定的 "
            f"[{limits['refreshMinMs']}, {limits['refreshMaxMs']}] ms 之外"
            "（用户 2026-09-16：每 300–1000 ms 刷新一次，允许偏移）")
    if limits["refreshMs"] != 1000:
        problems.append(f"REFRESH_MS 抽到 {limits['refreshMs']}（AU 计划 §3.2 取的是上沿 1000）")
    if limits["UNSUPPORTED"] != -1:
        problems.append(f"UNSUPPORTED 抽到 {limits['UNSUPPORTED']}（应为 -1）")

    # ---- ③ 守卫顺序
    checks += 1
    want_order = ["accept", "noPrev", "wraparound", "dtNonPositive", "tooLong"]
    if order != want_order:
        problems.append(f"sample() 守卫顺序 = {order}，期望 {want_order}"
                        "（★ 回绕必须排在 dt 判定之前，否则回绕会被当成'时刻问题'而漏掉重设基准）")

    # ---- 反例
    for name, cat, feed, expect in build_cases(limits):
        checks += 1
        m = Mirror(limits, teeth=(cat,) if cat and cat in teeth else ())
        got = [m.sample(rx, tx, at) for _, rx, tx, at in feed]
        if got != expect:
            problems.append(f"[{name}] 得到 {got}，期望 {expect}")

    # ---- 格式
    for name, bps, want in format_cases(limits):
        checks += 1
        m = Mirror(limits)
        got = m.format(bps, limits)
        want = limits["UNKNOWN"] if want is None else want
        if got != want:
            problems.append(f"[格式 {name}] 得到 {got!r}，期望 {want!r}")

    # ---- formatBoth
    checks += 1
    m = Mirror(limits)
    got = m.format_both(None, limits)
    want = f"{limits['UNKNOWN']} {limits['UNKNOWN']}"
    if got != want:
        problems.append(f"[formatBoth(None)] 得到 {got!r}，期望 {want!r}")

    return {"ok": not problems, "problems": problems, "checks": checks,
            "limits": limits, "order": order}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--teeth", action="store_true",
                    help="有牙证伪：逐条摘掉守卫，每条都必须让用例转红")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args()

    base = run()
    if a.json:
        print(json.dumps(base, ensure_ascii=False, indent=2))
        return 0 if base["ok"] else 1

    print("=" * 74)
    print("AU · 网络速率差分反例套件（⛔ 本脚本是【镜像】，产品执行见 AU6 真机）")
    print("=" * 74)
    if base["limits"]:
        print(f"抽取自 NetRate.kt：maxStepMs={base['limits']['maxStepMs']}  "
              f"UNKNOWN={base['limits']['UNKNOWN']!r}  "
              f"UNSUPPORTED={base['limits']['UNSUPPORTED']}  "
              f"fmtByteMax={base['limits']['fmtByteMax']}")
        print(f"sample() 守卫顺序：{' → '.join(base['order'])}")
    print(f"用例数：{base['checks']}")

    if base["ok"]:
        print("\n✅ 全部通过（含 4 类反例）")
    else:
        print(f"\n❌ {len(base['problems'])} 条不通过：")
        for p in base["problems"]:
            print(f"   · {p}")

    if not a.teeth:
        print("\n（未跑有牙证伪；加 --teeth 验证用例真的盯着守卫）")
        return 0 if base["ok"] else 1

    # ---- 有牙：每条守卫摘掉 ⇒ 必须有红
    print("\n" + "-" * 74)
    print("有牙证伪：逐条摘掉守卫，每条都必须让用例转红")
    print("-" * 74)
    if not base["ok"]:
        print("⚠️ 基线本来就红 ⇒ 有牙证伪无意义，先修基线。")
        return 1

    all_toothed = True
    for tooth, why in [
        ("first", "首拍返回 Rate(0,0)（伪装成『没有流量』）"),
        ("wrap", "回绕照算（会出现负数或巨大值）"),
        ("dt", "dt<=0 照算（除零被吞成 0）"),
        ("long", "超长间隔照算（中间的重置被算进速率）"),
    ]:
        r = run(teeth=(tooth,))
        red = not r["ok"]
        mark = "✅ 转红" if red else "❌ 仍然全绿"
        if not red:
            all_toothed = False
        print(f"  摘掉「{tooth}」({why}) ⇒ {mark}")
        if red:
            for p in r["problems"][:2]:
                print(f"       ↳ {p}")

    print()
    if all_toothed:
        print("✅ 有牙：4 条守卫各自都有用例盯着")
        return 0
    print("❌ 无牙：有条守卫摘掉后用例仍全绿 —— 那些用例没在盯它")
    return 1


if __name__ == "__main__":
    sys.exit(main())
