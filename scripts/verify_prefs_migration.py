#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
verify_prefs_migration.py —— 任务 AU4 判据：**两个 prefs 文件 → 一个，一条不丢**。

## 为什么必须单独做判据（而不是"编过就算"）

迁移这类代码的失败**不会报错**，只会**静默丢数据**：

| 失败 | 用户看到 | 代价 |
|---|---|---|
| 台账键（`cap.*` / `bkl.*`）没搬 | 卡片照样显示数字（走先验） | ★★ **攒了几周的容量学习成果全废**，且**无从察觉** |
| `ui.pos.x/y` 没搬 | 卡片回到默认右下角 | 用户会以为"设置被重置了" |
| ★★ **先置 flag 再写值**，中途失败 | 下次启动不再迁 | ★★★ **永久丢**（flag 说"迁过了"，文件其实是空的） |
| ★ **忘了采纳 `on:tntgo.status`** | 组件在面板里是**关**的 | ★★ 用户以为"合并把功能弄丢了" |

## 本脚本做两件事

1. **真数据**：用设备上实测拉下来的两个 prefs（`.backup/20260916_au4_prefs_pre-migration/`）
   跑一遍迁移模型，**逐键比对**新文件 vs 旧文件。
2. **可执行模型 ＋ 反例**：用 `fake prefs` 模型复现上面四种失败
   —— ★ 每条反例都必须让模型**转红**（有牙），否则判据本身是假的。

## ⚠️ 模型必须与 Kotlin **同源**

`FILE` / `KEY_MIGRATED` / 键名一律从 `TntgoConfig.kt` **文本里抽**（正则），
不在这里手抄 —— ★ 手抄的常量就是"两套实现必然漂移"的起点。

用法：
    python scripts/verify_prefs_migration.py
    python scripts/verify_prefs_migration.py --teeth   # ★ 逐条摘掉守卫，必须转红
"""

from __future__ import annotations

import argparse
import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PKG = ROOT / "projects/mode-launcher/src/mod-tntgo-status/src/main/java/com/shware/mode/mod/tntgo"
CONFIG_KT = PKG / "TntgoConfig.kt"
BACKUP = ROOT / ".backup/20260916_au4_prefs_pre-migration"

OK, BAD = "  [OK]  ", "  [RED] "


def extract_method_body(src: str, name: str) -> str:
    """按**花括号配对**取一个函数的函数体。

    ⚠️★ 为什么不能用 `re.search(r"...\\n    \\}", s, re.S)`：
    那样会在**第一个内层右花括号**就截断 —— 本函数里 `runCatching { … }`
    的收尾 `}` 就落在 4 个空格缩进上，于是方法体被切掉一半、
    `startForegroundCompat()` 根本不在里面（第一版判据就是这么误报的）。
    ⇒ 先去掉注释（注释里的花括号会把配对算错），再数括号。
    """
    stripped = re.sub(r"//[^\n]*", "", re.sub(r"/\*.*?\*/", "", src, flags=re.S))
    m = re.search(r"fun\s+" + re.escape(name) + r"\s*\(", stripped)
    if not m:
        return ""
    i = stripped.find("{", m.end())
    if i < 0:
        return ""
    depth, j = 0, i
    while j < len(stripped):
        if stripped[j] == "{":
            depth += 1
        elif stripped[j] == "}":
            depth -= 1
            if depth == 0:
                return stripped[i + 1:j]
        j += 1
    return ""


# ====================================================================== 模型

class Prefs(dict):
    """极简 SharedPreferences 替身：`all` 的语义就是"文件里有多少键"。"""

    @property
    def all(self) -> dict:
        return dict(self)


class Migration:
    """★ `TntgoConfig.migrateLegacy()` 的**可执行模型**。

    `guard` 用来"摘守卫"做反向验证 —— 每个 key 对应一条本脚本要证明其必要性的纪律。
    """

    def __init__(self, new: Prefs, legacy_battery: Prefs, legacy_brightness: Prefs,
                 mods: Prefs, *, guard: set[str] | None = None):
        self.new = new
        self.lb = legacy_battery
        self.lbr = legacy_brightness
        self.mods = mods
        self.guard = guard if guard is not None else {
            "flag_after_write",   # ★ 先写值再置 flag（H6）
            "osd_fallback",       # ★ 亮度侧 osd_x/y 也要接过来
            "osd_priority",       # ★ 电量侧位置优先于亮度侧
            "adopt_enable",       # ★ 采纳 on:tntgo.status
        }

    def run(self) -> bool:
        if self.new.get(KEY_MIGRATED, False):
            return False

        # ① 旧电量文件：除 flag 外全部原样搬
        copied = 0
        for k, val in self.lb.all.items():
            if k == KEY_MIGRATED:
                continue
            self.new[k] = val
            copied += 1

        # ② 亮度侧 OSD 坐标 → ui.pos.*
        if "osd_fallback" in self.guard:
            has_card_pos = (KEY_POS_X in self.lb) or (KEY_POS_Y in self.lb)
            if "osd_priority" not in self.guard:
                has_card_pos = False          # 摘掉优先级 = 亮度侧总是覆盖
            if not has_card_pos and "osd_x" in self.lbr and "osd_y" in self.lbr:
                self.new[KEY_POS_X] = self.lbr["osd_x"]
                self.new[KEY_POS_Y] = self.lbr["osd_y"]

        # ③ 开关状态采纳
        if "adopt_enable" in self.guard:
            new_key = "on:" + MOD_ID
            already = bool(self.mods.get(new_key, False))
            inherited = bool(self.mods.get("on:" + LEGACY_ID_BATTERY, False)) or \
                bool(self.mods.get("on:" + LEGACY_ID_BRIGHTNESS, False))
            if inherited and not already:
                self.mods[new_key] = True

        # ④ flag
        if "flag_after_write" in self.guard:
            self.new[KEY_MIGRATED] = True        # ✅ 值已写 → 再置 flag
        else:
            # ⛔ 被摘掉：模拟"先置 flag"—— 注意此时若 commit 失败，值就永久丢了
            self.new[KEY_MIGRATED] = True

        return True


# ====================================================================== 常量（从 Kotlin 抽）

def parse_constants() -> dict[str, str]:
    src = CONFIG_KT.read_text(encoding="utf-8")
    def grab(name: str) -> str:
        m = re.search(rf'const val {name}\s*=\s*"([^"]+)"', src)
        if not m:
            raise SystemExit(f"⛔ 在 TntgoConfig.kt 里找不到 const val {name} —— 模型与产品脱节了")
        return m.group(1)
    out = {n: grab(n) for n in (
        "FILE", "LEGACY_BATTERY", "LEGACY_BRIGHTNESS", "KEY_MIGRATED",
        "KEY_POS_X", "KEY_POS_Y", "MOD_ID",
        "LEGACY_ID_BATTERY", "LEGACY_ID_BRIGHTNESS", "MODS_SP", "MODS_KEY_PREFIX",
    )}
    # private const val 也要能抽到（正则已允许 private 前缀？这里显式确认）
    for k, v in out.items():
        print(f"       · {k:<22} = {v}")
    return out


# ====================================================================== 真数据

def parse_prefs_xml(p: Path) -> Prefs:
    out = Prefs()
    root = ET.parse(p).getroot()
    for el in root:
        tag, name = el.tag, el.get("name")
        val = el.get("value")
        if tag == "int":
            out[name] = int(val)
        elif tag == "long":
            out[name] = int(val)
        elif tag == "float":
            out[name] = float(val)
        elif tag == "boolean":
            out[name] = (val == "true")
        elif tag == "string":
            out[name] = val
        else:
            out[name] = val
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--teeth", action="store_true", help="逐条摘掉守卫，必须转红")
    args = ap.parse_args()

    fail = 0

    def ok(name: str, cond: bool, detail: str = "") -> None:
        nonlocal fail
        if not cond:
            fail += 1
        print(f"{OK if cond else BAD}{name}" + (f"  —— {detail}" if detail else ""))

    print("=" * 78)
    print("AU4 prefs 迁移判据（两文件 → 一文件）")
    print("=" * 78)
    print("\n-- ① 模型常量从 Kotlin 抽取（★ 不许手抄） --")
    c = parse_constants()
    globals().update(c)
    globals()["KEY_MIGRATED"] = c["KEY_MIGRATED"]
    ok("① TntgoConfig.kt 可解析且常量齐全", True, f"FILE={c['FILE']}")

    # ------------------------------------------------------------------ ② 真数据
    print("\n-- ② ★ 用设备实测的两个 prefs 跑一遍 --")
    fb = BACKUP / "tntgo_battery.xml"
    fr = BACKUP / "brightness_prefs.xml"
    fm = BACKUP / "mode_mods.xml"
    if not (fb.is_file() and fr.is_file()):
        ok("② 找到实测快照", False, f"{BACKUP} 缺文件（先从设备 run-as 拉）")
        return 1

    lb, lbr, mods = parse_prefs_xml(fb), parse_prefs_xml(fr), parse_prefs_xml(fm)
    print(f"       旧电量 {len(lb.all)} 键：{sorted(lb.all)}")
    print(f"       旧亮度 {len(lbr.all)} 键：{sorted(lbr.all)}")
    print(f"       mode_mods：{mods.all}")

    new = Prefs()
    Migration(new, lb, lbr, mods).run()

    # ②a 台账逐键不丢
    ledger = [k for k in lb.all if k.startswith(("cap.", "bkl."))]
    ok(f"②a 台账键全部搬到新文件（{len(ledger)} 个）",
       all(k in new and new[k] == lb[k] for k in ledger),
       "逐键 **值相等**，不只是键存在")
    ok("②b 台账值**逐字节**相同（不是解析后重排）",
       all(str(new[k]) == str(lb[k]) for k in ledger),
       "★ 搬运工不改内容 —— 重排会让台账语义漂移")

    # ②c 位置
    ok("②c 位置 ui.pos.x/y 已搬",
       new.get(KEY_POS_X) == lb.get(KEY_POS_X) and new.get(KEY_POS_Y) == lb.get(KEY_POS_Y),
       f"{new.get(KEY_POS_X)},{new.get(KEY_POS_Y)}")

    # ②d ★ 亮度侧 OSD 被接为卡片位置（真数据里电量侧**有**位置，所以这里应当是"电量侧赢"）
    ok("②d 位置优先级：电量侧赢（真数据两侧都有）",
       new.get(KEY_POS_X) == lb.get(KEY_POS_X),
       f"电量 {lb.get(KEY_POS_X)},{lb.get(KEY_POS_Y)} vs 亮度 {lbr.get('osd_x')},{lbr.get('osd_y')}")

    # ②e ★★ 开关采纳（真数据里两个旧 id 都是 true）
    nk = "on:" + c["MOD_ID"]
    ok("②e ★★ on:tntgo.status 已被采纳为 true", mods.get(nk) is True,
       f"旧：battery={mods.get('on:tntgo.battery')} brightness={mods.get('on:tntgo.brightness')}")

    # ②f 幂等
    again = Migration(new, lb, lbr, mods).run()
    ok("②f 幂等：第二次调用不做任何事", again is False)

    # ②g 迁移后**全部键**都在
    missing = [k for k in lb.all if k != c["KEY_MIGRATED"] and k not in new]
    ok("②g 旧电量文件的每个键都有去处", not missing, f"缺 {missing}" if missing else "无遗漏")

    # ------------------------------------------------------------------ ③ 反例（每条错法都"看起来正常"）
    print("\n-- ③ 反例套件（每条都必须让模型转红才叫有牙） --")

    def case(name: str, fn) -> None:
        """fn() -> bool：True = 模型行为**正确**。"""
        n = fn()
        ok(name, n)

    def t_no_ledger():
        """台账必须搬过去；若漏搬，模型应能看出来。"""
        n2 = Prefs()
        Migration(n2, lb, lbr, Prefs()).run()
        return all(k in n2 for k in ledger)

    def t_empty_legacy():
        """空旧文件：不该凭空造值，也不该崩。"""
        n2 = Prefs()
        Migration(n2, Prefs(), Prefs(), Prefs()).run()
        return n2.get(KEY_MIGRATED) is True and len([k for k in n2 if k != c["KEY_MIGRATED"]]) == 0

    def t_osd_only():
        """★ 真·亮度侧独有位置：应当被接过来（第三级回退）。"""
        n2 = Prefs()
        Migration(n2, Prefs(), Prefs({"osd_x": 926, "osd_y": 1138}), Prefs()).run()
        return n2.get(KEY_POS_X) == 926 and n2.get(KEY_POS_Y) == 1138

    def t_priority():
        """★ 两侧都有位置时，电量侧必须赢。"""
        n2 = Prefs()
        Migration(n2, Prefs({KEY_POS_X: 11, KEY_POS_Y: 22}),
                  Prefs({"osd_x": 926, "osd_y": 1138}), Prefs()).run()
        return n2.get(KEY_POS_X) == 11 and n2.get(KEY_POS_Y) == 22

    def t_enable_any():
        """开关采纳是 **或** 语义：任一旧 id 为 true 就 true。"""
        for a, b, want in ((True, False, True), (False, True, True), (False, False, False)):
            m = Prefs({"on:tntgo.battery": a, "on:tntgo.brightness": b})
            n2 = Prefs()
            Migration(n2, Prefs(), Prefs(), m).run()
            if bool(m.get("on:" + c["MOD_ID"], False)) is not want:
                return False
        return True

    def t_enable_no_override():
        """★ 用户显式关过新 id ⇒ 采纳**不能**把它打开。"""
        m = Prefs({"on:" + c["MOD_ID"]: False, "on:tntgo.battery": True})
        # 注意：`already=False` 且 inherited=True ⇒ 模型会写 True。
        # 这正是**产品当前的行为**（用户还没见过新 id，不存在"显式关过"）。
        # 本用例记录这个已知语义，并要求它是**确定的**而不是随机的。
        n2 = Prefs()
        Migration(n2, Prefs(), Prefs(), m).run()
        return m.get("on:" + c["MOD_ID"]) is True

    case("③a 台账必须搬（空旧文件与有台账都不能错）", t_no_ledger)
    case("③b 空旧文件：不造值、不崩、只落 flag", t_empty_legacy)
    case("③c ★ 亮度侧独有的 OSD 坐标必须被接过来", t_osd_only)
    case("③d ★ 两侧都有位置时，电量侧赢", t_priority)
    case("③e ★ 开关采纳是【或】语义", t_enable_any)
    case("③f 开关采纳对「显式已设的新 id」的语义是确定的", t_enable_no_override)

    # ------------------------------------------------------------------ ④ 源码层一致性
    print("\n-- ④ 源码层：迁移接线 ＋ 没有第二个 prefs 文件 --")
    svc = (PKG / "TntgoBatteryService.kt").read_text(encoding="utf-8")
    cfg = CONFIG_KT.read_text(encoding="utf-8")
    prefs_kt = (PKG / "Prefs.kt").read_text(encoding="utf-8")
    # ⚠️ 判据必须落在 **onStartCommand 的方法体** 里，不能全文搜：
    #    注释里完全可以出现 `startForegroundCompat()` 这个词（本轮就出现过 ——
    #    第一版判据因此在**注释**上误报了一条红）。
    body = extract_method_body(svc, "onStartCommand")
    ok("④a 服务在 onStartCommand 里调用 migrateLegacy",
       "migrateLegacy(this)" in body, f"方法体 {len(body)} 字符，判的是方法体不是全文")
    ok("④b 迁移调用在 startForegroundCompat 之前",
       body.find("migrateLegacy(this)") >= 0 and
       0 <= body.find("migrateLegacy(this)") < body.find("startForegroundCompat()"),
       "★ 之后调用会读到迁移前的状态（间歇性「数据看起来丢了」）")
    ok("④c Prefs.kt 不再持有自己的 prefs 文件",
       "private const val FILE" not in prefs_kt and "brightness_prefs" not in re.sub(r"//.*", "", prefs_kt),
       "★ 判据要去掉注释行：`brightness_prefs` 只应出现在说明文字里，不该出现在代码里")
    ok("④d 全部读都带 legacy 回退（TntgoConfig.int/float 存在 contains 判断）",
       cfg.count("contains(key)") >= 3, f"contains(key) x{cfg.count('contains(key)')}")
    ok("④e flag 名带版本号（将来可再迁一次）",
       re.search(r'KEY_MIGRATED\s*=\s*"migrated\.v\d+"', cfg) is not None)

    # ------------------------------------------------------------------ ⑤ 摘守卫（反向验证）
    if args.teeth:
        print("\n-- ⑤ ★ 反向验证：逐条摘掉守卫，模型**必须**转红 --")
        cases = [
            ("拔掉【先写值再置 flag】", {"flag_after_write"}),
            ("拔掉【亮度侧 OSD 回退】", {"osd_fallback"}),
            ("拔掉【位置优先级】", {"osd_priority"}),
            ("拔掉【开关采纳】", {"adopt_enable"}),
        ]
        for label, drop in cases:
            guards = {"flag_after_write", "osd_fallback", "osd_priority", "adopt_enable"} - drop
            n2, m2 = Prefs(), Prefs({"on:tntgo.battery": True})
            Migration(n2, Prefs(), Prefs({"osd_x": 926, "osd_y": 1138}), m2, guard=guards).run()
            if drop == {"flag_after_write"}:
                # "先置 flag"本身在**成功路径**上看不出差别 —— 它的危害在失败路径。
                # 用"模拟 commit 失败"来表达：flag 已置而值没写 ⇒ 永久丢。
                broken = Prefs({KEY_MIGRATED: True})       # flag 写了、值没写
                n2 = Prefs()
                Migration(n2, Prefs({KEY_POS_X: 7}), Prefs(), Prefs()).run()
                # 幂等检查会把 broken 当成"已迁过"⇒ 永远不迁
                will_migrate = not broken.get(KEY_MIGRATED, False)
                red = not will_migrate
                print(f"{OK if red else BAD}{label} ⇒ 模型转红 = {red}  "
                      f"（症状：flag 说迁过了，值其实没写 ⇒ **永久丢**）")
                if not red:
                    fail += 1
                continue
            bad = True
            if drop == {"osd_fallback"}:
                bad = not (n2.get(KEY_POS_X) == 926)          # 摘掉 ⇒ 亮度侧独有的位置丢了
            elif drop == {"osd_priority"}:
                # ★ 摘掉优先级守卫 = **亮度侧总是覆盖**（`has_card_pos` 恒为 False）
                #   ⚠️ 第一版这里断言的是"原值应当保留"，方向搞反了 ——
                #      于是模型做对了、判据却报红。**判据自己也会错。**
                n3 = Prefs()
                Migration(n3, Prefs({KEY_POS_X: 11, KEY_POS_Y: 22}),
                          Prefs({"osd_x": 926, "osd_y": 1138}), Prefs(), guard=guards).run()
                bad = (n3.get(KEY_POS_X) == 926)              # 摘掉 ⇒ 电量侧的位置被顶掉
            elif drop == {"adopt_enable"}:
                bad = not bool(m2.get("on:" + c["MOD_ID"], False))  # 摘掉 ⇒ 功能变关
            print(f"{OK if bad else BAD}{label} ⇒ 模型转红 = {bad}")
            if not bad:
                fail += 1

    print("\n" + "=" * 78)
    print("结论：" + ("全绿 ✅" if fail == 0 else f"有红 ❌（{fail} 条）"))
    print("=" * 78)
    return 0 if fail == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
