#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
_diag_apk_classes.py —— 在 **APK 产物 ＋ 源码** 两侧查"合并是否真的干净"。

## 为什么必须查产物而不是查源码

任务 AU3b 把 `mod-tntgo-battery` 与 `mod-tntgo-brightness` 并进了 `mod-tntgo-status`。
源码层面"看着对"不等于产物对，两种失败只在**合并后的 dex** 里才现形：

| 失败 | 源码看 | 产物看 |
|---|---|---|
| 两个模块都还在 `implementation(...)` 里 | 各自都能编过 | ★ **同一个类两份** ⇒ 装上了也是**两个窗** |
| 改了包名但漏搬一个类 | 新模块编得过 | ★ 旧包名**还在包里** ⇒ 那份代码是"活着但没人用"的幽灵 |
| `MOD_ID` / `layerId` 只改了一处 | gradle 无感 | ★ 宿主广播的 target 对不上 ⇒ **图层隐藏静默失效** |

## ⚠️ 本脚本自己踩过的坑（第一版就错了，留档）

1. ★ **`tntgo.status` 不在 dex 里** —— 它是 `AndroidManifest` 的 `<meta-data>`，
   编译进 **`resources.arsc`**。第一版去 dex 里找 ⇒ 报了一条**假红**
   （"新的唯一 MOD_ID 找不到"）。**产物要挑对：字符串常量看 dex，manifest 值看 arsc。**
2. ★ **"旧 MOD_ID 出现次数"不是判据** —— `layerId` 的字符串是**真需要**改的，
   而**历史注释**里留着 `tntgo.battery` 是无害的。按"出现即红"会在**注释**上误报。
   ⇒ 正解是**把 `layerId` 的取值与 manifest 的 `MOD_ID` 做一致性比对**（语义判据，不是计数）。

用法：
    python scripts/_diag_apk_classes.py [apk 路径]
默认 apk：projects/mode-launcher/src/powertoys/build/outputs/apk/debug/powertoys-debug.apk
"""

from __future__ import annotations

import re
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_APK = ROOT / "projects/mode-launcher/src/powertoys/build/outputs/apk/debug/powertoys-debug.apk"
PKG_DIR = ROOT / "projects/mode-launcher/src/mod-tntgo-status/src/main/java/com/shware/mode/mod/tntgo"
MOD_MANIFEST = ROOT / "projects/mode-launcher/src/mod-tntgo-status/src/main/AndroidManifest.xml"

# ★ `TntgoConfig.kt` —— 它里面的 `const val MOD_ID` 是**迁移时写 `on:<MOD_ID>` 用的那个值**，
#   必须与 manifest 一致（见 ④ 的说明：一个不引用被测对象的判据等于没有判据）。
CONFIG_KT = PKG_DIR / "TntgoConfig.kt"

# ★ 合并后的 manifest —— **APK 里真正生效的那一份**（比模块源 manifest 更权威）。
#   ⚠️ 为什么查它而不是 `resources.arsc`：`MOD_ID` 走的是 `android:name`（字符串），
#      **aapt 不会为它生成资源 ID** ⇒ arsc 里根本没有这个字面量。
#      （第一版判据去 arsc 里找，报了一条假红 —— 见文件头"本脚本自己踩过的坑"。）
MERGED_MANIFESTS = [
    ROOT / "projects/mode-launcher/src/powertoys/build/intermediates/merged_manifest/debug/processDebugMainManifest/AndroidManifest.xml",
]

# (类描述符, 说明) —— 必须存在
EXPECT = [
    (b"Lcom/shware/mode/mod/tntgo/TntgoBatteryService;", "合并后的契约服务（唯一窗口 owner 候选）"),
    (b"Lcom/shware/mode/mod/tntgo/BrightnessModService;", "亮度逻辑服务（已摘掉 MOD 契约）"),
    (b"Lcom/shware/mode/mod/tntgo/BrightnessSettingsActivity;", "★ 改名后的亮度设置页（防同名冲突）"),
    (b"Lcom/shware/mode/mod/tntgo/SettingsActivity;", "电量设置页（MOD_SETTINGS 指向它）"),
    (b"Lcom/shware/mode/mod/tntgo/KeyFilterService;", "无障碍按键过滤器"),
    (b"Lcom/shware/mode/mod/tntgo/NetRate;", "AU1 新增：上下行速率差分"),
    (b"Lcom/shware/mode/mod/tntgo/NetStatus;", "AU1 新增：连接状态三态"),
]

# 旧包名 —— 必须 **0**（残留 = 幽灵代码）
FORBIDDEN = [
    (b"Lcom/shware/mode/mod/brightness/BrightnessCore;", "旧包名的 BrightnessCore"),
    (b"Lcom/shware/mode/mod/brightness/TntgoBkl;", "旧包名的 TntgoBkl"),
    (b"Lcom/shware/mode/mod/brightness/SettingsActivity;", "旧包名的设置页"),
    (b"Lcom/shware/mode/mod/brightness/KeyFilterService;", "旧包名的按键过滤器"),
]

OK, BAD = "  [OK]  ", "  [RED] "


def main() -> int:
    apk = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_APK
    if not apk.is_file():
        print(f"{BAD}找不到 APK：{apk}")
        return 1

    print("=" * 78)
    print(f"AU 合并产物判据 —— {apk.name}  ({apk.stat().st_size} B)")
    print("=" * 78)

    z = zipfile.ZipFile(apk)
    names = [n for n in z.namelist() if re.match(r"classes\d*\.dex$", n)]
    dex = b"".join(z.read(n) for n in names)
    arsc = z.read("resources.arsc") if "resources.arsc" in z.namelist() else b""
    print(f"dex {len(names)} 个（{len(dex)} B）；resources.arsc {len(arsc)} B\n")

    fail = 0

    def ok(name: str, cond: bool, detail: str = "") -> None:
        nonlocal fail
        if not cond:
            fail += 1
        print(f"{OK if cond else BAD}{name}" + (f"  —— {detail}" if detail else ""))

    # ------------------------------------------------------------------ ① 类在
    print("-- ① dex：必须存在的类 --")
    for cls, why in EXPECT:
        n = len(re.findall(re.escape(cls), dex))
        ok(f"① {n:3d} 次  {cls.decode().split('/')[-1][:-1]:<28} {why}", n >= 1)

    # ------------------------------------------------------------------ ② 旧包名不在
    print("\n-- ② dex：旧包名不得残留（残留 = 幽灵代码 / 两个窗） --")
    for cls, why in FORBIDDEN:
        n = len(re.findall(re.escape(cls), dex))
        ok(f"② {n:3d} 次  {why}", n == 0)

    # ------------------------------------------------------------------ ③ MOD_ID 在合并后的 manifest
    print("\n-- ③ ★ 合并后的 manifest：这是 APK 里真正生效的一份 --")
    merged = next((p for p in MERGED_MANIFESTS if p.is_file()), None)
    if ok3 := (merged is not None):
        mtext = merged.read_text(encoding="utf-8")
        ids = re.findall(r'com\.shware\.mode\.MOD_ID"\s*\n?\s*android:value="([^"]+)"', mtext)
        # ⚠️ 合并后的 manifest 里有**全部** mod 的 id（perf.mon / live.caption / …）——
        #    判据只能是"本 mod 的 id 在、且旧 id 不在"，**不是**"列表里只有它一个"。
        #    （第一版写成 `== ["tntgo.status"]` ⇒ 又一条假红。）
        ok("③ 合并后含 MOD_ID `tntgo.status`", "tntgo.status" in ids, f"实为 {ids}")
        ok("③ 合并后 MOD_ID 总数 = 4（perfmon/livecaption/perfmode/tntgo-status）",
           len(ids) == 4, f"实为 {len(ids)} 个：{ids}")
        print(f"       来源：{merged.relative_to(ROOT)}")
        print("       ⚠️ 顺带说明：`MOD_ID` 是 manifest 字符串，aapt **不为它生成资源 ID**")
        print("          ⇒ `resources.arsc` 里【查不到】它是正常的，不是缺陷。")
        for old in ("tntgo.battery", "tntgo.brightness"):
            hits = len(re.findall(r'MOD_ID"\s*\n?\s*android:value="' + re.escape(old) + '"', mtext))
            ok(f"③ 合并后没有旧 MOD_ID {old}", hits == 0)
    else:
        ok("③ 找得到合并后的 manifest", False,
           "先跑 :powertoys:processDebugMainManifest（或 assembleDebug）")

    # ------------------------------------------------------------------ ④ ★ layerId ≡ MOD_ID
    print("\n-- ④ ★ 三处交叉一致：manifest 的 MOD_ID ≡ 两个服务的 layerId ≡ TntgoConfig.MOD_ID --")
    if not MOD_MANIFEST.is_file():
        ok("④ 模块 manifest 存在", False, str(MOD_MANIFEST))
    else:
        myth = MOD_MANIFEST.read_text(encoding="utf-8")
        mod_ids = re.findall(r'com\.shware\.mode\.MOD_ID"\s+android:value="([^"]+)"', myth)
        ok("④ manifest 里恰好一个 MOD_ID", len(mod_ids) == 1, f"实为 {mod_ids}")
        want = mod_ids[0] if len(mod_ids) == 1 else None

        # ⚠️⚠️ 这里**必须**把 `TntgoConfig.kt` 里的 `MOD_ID` 也拉进来比。
        #   第一版只比 "manifest vs layerId" —— 那条链**两边同源**，
        #   于是把 Kotlin 常量改成旧值，判据**照样全绿**（实测确认过）。
        #   而 `TntgoConfig.MOD_ID` 是**迁移时写 `on:<MOD_ID>` 用的那个值**
        #   ⇒ 它错了，症状是「开关采纳写到一个没人看的键上」⇒ **功能静默变关**。
        #   ★ 一个不引用被测对象的判据等于没有判据。
        cfg_m = re.findall(r'const val MOD_ID\s*=\s*"([^"]+)"', CONFIG_KT.read_text(encoding="utf-8"))
        ok("④ TntgoConfig.kt 里恰好一个 MOD_ID", len(cfg_m) == 1, f"实为 {cfg_m}")
        cfg_id = cfg_m[0] if len(cfg_m) == 1 else None

        if want:
            found = {}
            for p in sorted(PKG_DIR.glob("*.kt")):
                for m in re.finditer(r'^\s*private val layerId = "([^"]+)"', p.read_text(encoding="utf-8"), re.M):
                    found[p.name] = m.group(1)
            ok("④ 找得到 layerId 声明", bool(found), f"{found}")
            for f, v in found.items():
                ok(f"④ {f} 的 layerId == {want}", v == want, f"实为 {v}")
            if cfg_id is not None:
                ok(f"④ TntgoConfig.MOD_ID == {want}", cfg_id == want,
                   f"实为 {cfg_id}（★ 它错 ⇒ 开关采纳写到没人看的键上 ⇒ 功能静默变关）")
            print("       ⚠️ 不一致的症状：图层管理的隐藏按钮【点了没反应】，且不报任何错")

    print("\n" + "=" * 78)
    print("结论：" + ("全绿 ✅" if fail == 0 else f"有红 ❌（{fail} 条）"))
    print("=" * 78)
    return 0 if fail == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
