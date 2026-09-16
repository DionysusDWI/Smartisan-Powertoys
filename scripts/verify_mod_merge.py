#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
verify_mod_merge.py —— 任务 AU（三合一状态卡片）**合并完整性**判据。

## 为什么需要它

把 `mod-tntgo-battery` 与 `mod-tntgo-brightness` 并进 `mod-tntgo-status` 时，
有三类失败**在编译期不一定报**、而且症状全部"看起来正常"：

| # | 失败 | 症状 | 为什么危险 |
|---|---|---|---|
| ① | 两个源模块的**同名顶层类**都搬进来了 | Kotlin 会报 Redeclaration（这条会拦） | 但若是**改名后忘了改引用**，就变成"设置页打不开" |
| ② | 旧模块的 `<service>` 还在且**也申报 `action.MOD`** | 宿主发现**两个 mod** | 面板出现两个瓷贴；两个 MOD_ID ⇒ `on:` 开关状态分裂 |
| ③ | **两个 MOD_ID 只改了一个** | `on:tntgo.status` 永远没有 | 卡片默认 `MOD_ENABLED_BY_DEFAULT=false` ⇒ **功能装了却是关的**，用户不知情 |
| ④ | 类文件比源码**旧** | `BUILD SUCCESSFUL` 但产物是上次的 | ★ 本仓库纪律 ⑥：**"看起来成功"是最贵的一种失败** |

## 用法

    python scripts/verify_mod_merge.py           # 只做静态检查（不需要构建）
    python scripts/verify_mod_merge.py --classes # 追加"类文件比源码新"检查

退出码：0 = 全绿；1 = 有红。
"""

from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "projects" / "mode-launcher" / "src"
MOD = SRC / "mod-tntgo-status"
PKG = MOD / "src" / "main" / "java" / "com" / "shware" / "mode" / "mod" / "tntgo"

# 合并前的两个源模块（**必须已不存在** —— 它们与新模块会重复类）
LEGACY_MODULES = ["mod-tntgo-battery", "mod-tntgo-brightness"]

# 合并后必须同时存在的成员（各自来自一个源模块 —— 少一个就是"搬漏了"）
#   battery 侧 8 个 + brightness 侧 6 个 + AU1 新增 2 个 = 16
EXPECTED_FILES = {
    # ---- 来自 mod-tntgo-battery
    "SettingsActivity.kt": "battery",
    "TntgoBatteryService.kt": "battery",
    "TntgoBklCurve.kt": "battery",
    "TntgoBklProfile.kt": "battery",
    "TntgoCapacity.kt": "battery",
    "TntgoConfig.kt": "battery",
    "TntgoPower.kt": "battery",
    "TntgoSerialReader.kt": "battery",
    # ---- 来自 mod-tntgo-brightness（SettingsActivity 必须已改名）
    "BrightnessCore.kt": "brightness",
    "BrightnessModService.kt": "brightness",
    "KeyFilterService.kt": "brightness",
    "Prefs.kt": "brightness",
    "BrightnessSettingsActivity.kt": "brightness",
    "TntgoBkl.kt": "brightness",
    # ---- AU1 新增（网络）
    "NetRate.kt": "au1",
    "NetStatus.kt": "au1",
}

# ★ 用户 2026-09-16 裁决的合并后 MOD_ID
TARGET_MOD_ID = "tntgo.status"

OK = "  [OK]  "
BAD = "  [RED] "


class Report:
    def __init__(self) -> None:
        self.fail = 0
        self.checks = 0

    def check(self, name: str, ok: bool, detail: str = "") -> bool:
        self.checks += 1
        if ok:
            print(f"{OK}{name}" + (f"  —— {detail}" if detail else ""))
        else:
            self.fail += 1
            print(f"{BAD}{name}" + (f"  —— {detail}" if detail else ""))
        return ok


def top_level_decls(text: str) -> list[str]:
    """抓顶层 `class/object/interface/enum class` 名。

    ⚠️ 只在**行首**匹配（缩进为 0）—— 嵌套类不算顶层，否则会把
       `object TAG` 之类内部声明误当成冲突。
    """
    rx = re.compile(r"^(?:internal\s+|private\s+|public\s+)?(?:class|object|interface|enum\s+class|abstract\s+class|open\s+class|sealed\s+class|data\s+class)\s+(\w+)")
    out = []
    for line in text.splitlines():
        m = rx.match(line)
        if m:
            out.append(m.group(1))
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--classes", action="store_true",
                    help="追加检查：编译出的 class 文件必须比 .kt 源码新")
    args = ap.parse_args()

    r = Report()
    print("=" * 78)
    print("AU 合并完整性判据 —— mod-tntgo-status")
    print("=" * 78)

    # ------------------------------------------------------------------ ① 模块存在
    r.check("① 新模块目录存在", MOD.is_dir(), str(MOD.relative_to(ROOT)))
    if not MOD.is_dir():
        return 1

    # ------------------------------------------------------------------ ② 源文件齐
    print("\n-- ② 两个源模块的成员是否都搬到了 --")
    got = {p.name for p in PKG.glob("*.kt")}
    for from_side in ("battery", "brightness", "au1"):
        want = {n for n, s in EXPECTED_FILES.items() if s == from_side}
        have = want & got
        miss = want - got
        r.check(f"② 来自 {from_side} 的 {len(want)} 个文件",
                not miss, f"实到 {len(have)}/{len(want)}" + (f"，缺 {sorted(miss)}" if miss else ""))

    # ------------------------------------------------------------------ ③ 无重复顶层类
    print("\n-- ③ 顶层类名不得重复（同名 = 编译期 Redeclaration） --")
    seen: dict[str, list[str]] = {}
    for p in sorted(PKG.glob("*.kt")):
        for d in top_level_decls(p.read_text(encoding="utf-8")):
            seen.setdefault(d, []).append(p.name)
    dup = {d: fs for d, fs in seen.items() if len(fs) > 1}
    r.check("③ 无重复顶层类名", not dup,
            f"共 {len(seen)} 个顶层类" + (f"；重复：{dup}" if dup else ""))

    # ★ 专门钉住那个真踩到的坑：两个 SettingsActivity
    r.check("③b 只有【一个】SettingsActivity",
            len(seen.get("SettingsActivity", [])) == 1,
            f"出现在 {seen.get('SettingsActivity', [])}")
    r.check("③c 亮度设置页已改名 BrightnessSettingsActivity",
            "BrightnessSettingsActivity" in seen,
            "改名是为了避开与电量设置页的同名冲突")

    # ------------------------------------------------------------------ ④ 旧模块不在了
    print("\n-- ④ 旧模块不得残留（残留 ⇒ 类重复 + 两个窗） --")
    for m in LEGACY_MODULES:
        r.check(f"④ {m} 已移除", not (SRC / m).exists(),
                "已删除整棵树（源码在 .backup/20260916_au3b_pre-move/ ＋ git 历史里）")

    # ------------------------------------------------------------------ ⑤ 契约唯一性
    print("\n-- ⑤ MOD 契约：本包只能有【一个】服务申报 action.MOD --")
    mf = MOD / "src" / "main" / "AndroidManifest.xml"
    if r.check("⑤ 新模块有自己的 AndroidManifest.xml", mf.is_file()):
        xml = mf.read_text(encoding="utf-8")
        # 按 <service ...> ... </service> 切块
        blocks = re.findall(r"<service\b.*?</service>", xml, re.S)
        declaring = [b for b in blocks if "com.shware.mode.action.MOD" in b]
        r.check("⑤ 申报 action.MOD 的 <service> 恰好 1 个",
                len(declaring) == 1, f"实为 {len(declaring)} 个")

        ids = re.findall(r'MOD_ID"\s+android:value="([^"]+)"', xml)
        r.check("⑤b MOD_ID 恰好 1 个", len(ids) == 1, f"实为 {ids}")
        r.check(f"⑤c MOD_ID == {TARGET_MOD_ID}", ids == [TARGET_MOD_ID], f"实为 {ids}")

        # ★ 两个 MOD_ID 只改一个 ⇒ `on:tntgo.status` 永远不存在
        for old in ("tntgo.battery", "tntgo.brightness"):
            r.check(f"⑤d 旧 MOD_ID `{old}` 已不在 manifest 里",
                    f'"{old}"' not in xml.replace('value="tntgo.status"', ""),
                    "残留会让宿主发现两个 mod、开关状态分裂")

        r.check("⑤e MOD_SETTINGS 指向电量设置页（相对类名 .SettingsActivity 可用）",
                'MOD_SETTINGS' in xml and '.SettingsActivity' in xml, "")
        r.check("⑤f 无障碍申报 MOD_A11Y 在（否则门被关掉时界面不会告警）",
                "MOD_A11Y" in xml and ".KeyFilterService" in xml, "")

    # ------------------------------------------------------------------ ⑥ 类文件比源码新
    if args.classes:
        print("\n-- ⑥ 类文件必须比 .kt 源码【新】（纪律 ⑥：过期产物 = 假成功） --")
        cls_dir = MOD / "build" / "tmp" / "kotlin-classes" / "debug"
        r.check("⑥ 编译输出目录存在", cls_dir.is_dir(), str(cls_dir.relative_to(ROOT)))
        if cls_dir.is_dir():
            cls = sorted(cls_dir.rglob("*.class"))
            # ★★ 判据必须是【逐文件】比对：`X.class` 只跟 `X.kt` 比。
            #
            # ⚠️ 第一版写的是"所有 class 都要新于**全包最新**源码" ⇒ **误报 79 条**。
            #    原因：Kotlin 增量编译**只重编改动文件及其依赖** ——
            #    改 `Prefs.kt` 不会让 `BrightnessCore.class` 重写，
            #    而它相对**它自己的源码**其实是新鲜的。
            #    ⇒ "相对最新源码"这个口径对增量构建**永远是红的**，等于没有判据。
            src_mtime = {p.name: p.stat().st_mtime for p in PKG.glob("*.kt")}
            stale, fresh = [], 0
            for c in cls:
                base = c.name.split("$")[0] + ".kt"
                if base not in src_mtime:
                    continue
                if c.stat().st_mtime + 1e-3 < src_mtime[base]:
                    stale.append(c.name)
                else:
                    fresh += 1
            print(f"        class 文件 {len(cls)} 个；逐文件判定：新鲜 {fresh}，过期 {len(stale)}")
            r.check("⑥ 无过期 class（每个 class 新于**它自己的**源码）", not stale,
                    f"过期 {len(stale)} 个：{stale[:6]}" if stale else f"{fresh} 个全部新鲜")

            # ⛔ **刻意不做**"孤儿 class"检查（这里曾写过一版，误报 18 条）
            #
            # 想查的是：改名/删模块之后，产物里是否留下没人再用的 class。
            # **做不到的原因（Kotlin 的语义）**：`X.class` 与 `X.kt` **不是一一对应** ——
            #   · `TntgoBatteryServiceKt.class`（顶层函数/属性容器）**没有**同名 .kt
            #   · 一个文件可以声明多个顶层类（`object TAG` 之类）
            #   · 内部类写成 `X$Y.class`，归并后仍与文件名对不上
            # ⇒ 按"文件名有没有对应 .kt"判孤儿**必然假红**。
            # ★ 一个会误报的判据比没有判据更贵（纪律 ⑨）—— 所以直接不写。
            #
            # ✅ 真正关心的那件事（旧模块的类没进包）由**产物侧**保证：
            #    `scripts/_diag_apk_classes.py` ② —— 在 dex 里查旧包名，**必须 0 次**。

            for want_cls in ("SettingsActivity", "BrightnessSettingsActivity",
                             "NetRate", "NetStatus", "TntgoBatteryService"):
                hit = [c for c in cls if c.name.split("$")[0] == want_cls]
                r.check(f"⑥b {want_cls}.class 产物在", bool(hit),
                        f"{len(hit)} 个" if hit else "缺失")

    print("\n" + "=" * 78)
    print(f"共 {r.checks} 条判据，红 {r.fail} 条 ⇒ " + ("全绿 ✅" if r.fail == 0 else "有红 ❌"))
    print("=" * 78)
    return 0 if r.fail == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
