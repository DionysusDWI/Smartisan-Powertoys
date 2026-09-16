package com.shware.mode.mod.tntgo

import android.content.Context
import android.util.Log

/**
 * ★ **本 mod 的本地配置**（`SharedPreferences`，mod 私有）。
 *
 * ## 存三件事
 *
 * 1. **卡片字号缩放**（用户 2026-09-14 §3 要求「做到 mod 设置里面」）
 * 2. **卡片位置**（长按拖动后落下的坐标）
 * 3. 容量学习的状态由 [TntgoCapacity] 管（**同一个 prefs 文件**，键前缀 `cap.`）；
 *    亮度台账由 [TntgoBklProfile] 管（同文件，键前缀 `bkl.`）
 *
 * ## ⚠️ 位置的两条纪律（都踩过）
 *
 * 1. ★★ **全程只用 `Gravity.TOP or Gravity.START`** ——
 *    亮度 mod 曾混用 `BOTTOM|CENTER_HORIZONTAL`（那种 gravity 下 `x` 是**居中偏移**）
 *    与 `TOP|START`（`x` 是**距左边缘**）⇒ 存出了 `(-145, 90)`，下次启动卡片被甩到屏外。
 * 2. ★ 存的是**窗口坐标 `params.x/y`**（相对内容区），**不是屏幕坐标** ——
 *    读回来直接赋给 `params` 即可自洽（两者差一个状态栏高度）。
 *
 * ---
 *
 * # ★★★ 任务 AU4：两个 prefs 文件 → 一个（**数据不能丢**）
 *
 * 合并前有两个文件，**两个都得迁**：
 *
 * | 旧文件 | 谁在用 | 里面有什么（★ 2026-09-16 设备实测） |
 * |---|---|---|
 * | `tntgo_battery` | 电量侧 | 卡片位置 `ui.pos.x/y`、字号 `ui.font.scale`、<br/>★★ **容量学习台账** `cap.*`、★ **亮度台账** `bkl.samples`/`bkl.curve` |
 * | `brightness_prefs` | 亮度侧 | ★ 实测**只有** `osd_x` / `osd_y`（那套长按/速率参数从未被设过） |
 *
 * ## ⛔ 为什么**不能**"把 [FILE] 改个名"就算迁移完
 *
 * `TntgoBatteryService` **每 30 s 轮询时会把 `cap.samples` / `bkl.curve` 整串重写**。
 * 若只改文件名：升级后**旧模块可能还在跑**，两边各写各的文件
 * ⇒ ★ **学习台账静默分叉**（用户攒的容量学习成果两边都不一样，且没有任何报错）。
 *
 * ## ★ 采用的形态：**legacy 回退读 ＋ 新文件写**
 *
 * ```
 * 读：tntgo_status 里有 → 用它；没有 → 读 tntgo_battery 的同名键
 * 写：只写 tntgo_status，绝不就地改写旧文件
 * ```
 *
 * ★ 为什么是"回退"而不是"把值复制到新文件"：
 * `cap.samples` / `bkl.samples` / `bkl.curve` 是**整串台账**，
 * 复制会让**同一份数据存两份**（以后改一处忘一处）；回退读是**零复制、零丢失**。
 * ★ 旧文件**不删** —— 它既是回退路，代价也只有 ~4.5 KB。
 *
 * ## ★★ 迁移顺序（H6）：**先读旧 → 写新 → 写成功才记 flag**
 *
 * 反过来（先记 flag）会在中途失败时**永久丢数据**：
 * 下次启动看到 flag 已置位就不再迁，而新文件其实是空的。
 * ⇒ 这里用 `commit()`（**同步**返回成败）而不是 `apply()`，并且**先写值再置 flag**。
 */
object TntgoConfig {

    private const val TAG = "ModeMod/TntgoCfg"

    /** ★ AU4：新的唯一 prefs 文件 */
    private const val FILE = "tntgo_status"

    /** ★ 旧的电量侧文件（只读；**不删**） */
    private const val LEGACY_BATTERY = "tntgo_battery"

    /** ★ 旧的亮度侧文件（只读；**不删**） */
    private const val LEGACY_BRIGHTNESS = "brightness_prefs"

    /** 迁移完成标记 —— ★ 只在**写成功之后**才置位 */
    private const val KEY_MIGRATED = "migrated.v1"

    /** ★ 亮度侧的旧 OSD 坐标键 —— 迁移目标就是下面的 `ui.pos.*` */
    private const val LEGACY_OSD_X = "osd_x"
    private const val LEGACY_OSD_Y = "osd_y"

    // ------------------------------------------------------------------ ★ MOD_ID（迁移要用）

    /** ★ 合并后的唯一 MOD_ID（必须与 manifest 一致；见 `_diag_apk_classes.py` 判据 ④） */
    const val MOD_ID = "tntgo.status"

    /** 旧的 MOD_ID —— ★ 只用于**迁移**（读开关状态），不要用在别处 */
    const val LEGACY_ID_BATTERY = "tntgo.battery"
    const val LEGACY_ID_BRIGHTNESS = "tntgo.brightness"

    /**
     * ★★ 宿主存 mod 开关的文件与键前缀。
     *
     * 见 `:app` 的 `com.shware.mode.mod.ModStore`：
     * ```
     * const val SP_NAME = "mode_mods"
     * const val KEY_PREFIX = "on:"
     * ```
     * ⚠️ **刻意抄字面量而不是 import** —— 与 `ModContract` 那条纪律一致：
     * mod 不依赖 `:app`（契约在 APK 边界上）。⇒ ★ **那边改了这里也要改。**
     */
    private const val MODS_SP = "mode_mods"
    private const val MODS_KEY_PREFIX = "on:"

    // ------------------------------------------------------------------ 字号

    /** ★ 字号缩放倍率 */
    const val KEY_FONT = "ui.font.scale"

    /** 没设过 = 1.0（原始大小） */
    const val DEF_FONT = 1.0f

    /** 可选档位（设置界面做成滑杆 + 刻度） */
    val FONT_STEPS = listOf(0.8f, 0.9f, 1.0f, 1.15f, 1.3f, 1.5f, 1.75f)

    const val FONT_MIN = 0.7f
    const val FONT_MAX = 2.0f

    // ------------------------------------------------------------------ 位置

    const val KEY_POS_X = "ui.pos.x"
    const val KEY_POS_Y = "ui.pos.y"

    /** 没存过位置的哨兵值（和亮度 mod 用同一套约定） */
    const val POS_UNSET = Int.MIN_VALUE

    // ------------------------------------------------------------------ 卡片尺寸

    /** 卡片宽度 dp（`WRAP_CONTENT` 会随内容跳，定宽更稳） */
    const val CARD_WIDTH_DP = 190

    /** 默认位置：右下角，离底边留出 TNT 任务栏**
     *
     * ⚠️ `y` 要够大 —— **TNT 任务栏是系统装饰层，在 overlay 之上**，
     * 压上去的话任务栏会盖住卡片底边（[Q1 §9.1](../plans/Q1-Mod框架.md) 层次表）。
     */
    const val DEFAULT_BOTTOM_INSET_DP = 90
    const val DEFAULT_RIGHT_INSET_DP = 40

    // ------------------------------------------------------------------ 读写

    /** ★ 新的唯一文件（**唯一写入口**） */
    private fun sp(ctx: Context) =
        ctx.applicationContext.getSharedPreferences(FILE, Context.MODE_PRIVATE)

    /** ★ 只读的旧文件（电量侧） */
    private fun legacyBattery(ctx: Context) =
        ctx.applicationContext.getSharedPreferences(LEGACY_BATTERY, Context.MODE_PRIVATE)

    /** ★ 只读的旧文件（亮度侧） */
    private fun legacyBrightness(ctx: Context) =
        ctx.applicationContext.getSharedPreferences(LEGACY_BRIGHTNESS, Context.MODE_PRIVATE)

    // ------------------------------------------------------------------ ★ 带 legacy 回退的读
    //
    // ⚠️ 三个 helper 一律先 `contains()` 再取 —— 不能用 `getInt(key, def)` 直接判，
    //    因为**存进去的合法值可能恰好等于 def**（例如字号正好 1.0），
    //    那样"有没有设过"就分不出来了，旧文件的值会被静默忽略。

    private fun int(ctx: Context, key: String, def: Int): Int {
        val v = sp(ctx)
        if (v.contains(key)) return v.getInt(key, def)
        val old = legacyBattery(ctx)
        return if (old.contains(key)) old.getInt(key, def) else def
    }

    private fun float(ctx: Context, key: String, def: Float): Float {
        val v = sp(ctx)
        if (v.contains(key)) return v.getFloat(key, def)
        val old = legacyBattery(ctx)
        return if (old.contains(key)) old.getFloat(key, def) else def
    }

    /**
     * ★ AU4：给**同文件的另一个门面** [Prefs] 用的读接口。
     *
     * ⚠️ 为什么开成 `internal` 而不是让 [Prefs] 自己再写一套回退：
     * 「新文件 → 旧电量文件」这条回退链**只能有一个实现**。
     * 两套实现必然漂移，而漂移的症状是**同一个键两个门面读出不同的值**
     * —— 那是最难查的一类不一致（没有任何报错）。
     */
    internal fun legacyInt(ctx: Context, key: String, def: Int): Int = int(ctx, key, def)

    internal fun legacyString(ctx: Context, key: String): String? {
        val v = sp(ctx)
        if (v.contains(key)) return v.getString(key, null)
        val old = legacyBattery(ctx)
        return if (old.contains(key)) old.getString(key, null) else null
    }

    /** ★ 同文件的另一个门面 [Prefs] 的**写入口**（共用同一个文件，不是第二份） */
    internal fun write(ctx: Context): android.content.SharedPreferences = sp(ctx)

    // ------------------------------------------------------------------ 字号

    fun fontScale(ctx: Context): Float =
        float(ctx, KEY_FONT, DEF_FONT).coerceIn(FONT_MIN, FONT_MAX)

    fun setFontScale(ctx: Context, v: Float) {
        sp(ctx).edit().putFloat(KEY_FONT, v.coerceIn(FONT_MIN, FONT_MAX)).apply()
    }

    // ------------------------------------------------------------------ 位置

    /**
     * ★ 卡片位置。
     *
     * ⚠️ 回退链有**三级**：新文件 → 旧电量文件 → ★ **旧亮度文件的 `osd_x/osd_y`**。
     * 第三级是 AU4 特意加的：合并后**只剩一个窗**，
     * 亮度那张 OSD 卡片的位置是用户**亲手拖过**的（2026-09-16 实测 `926,1138`），
     * 不接过来的话用户的拖动成果会**没有任何提示地消失**。
     */
    fun posX(ctx: Context): Int {
        val two = int(ctx, KEY_POS_X, POS_UNSET)
        if (two != POS_UNSET) return two
        val b = legacyBrightness(ctx)
        return if (b.contains(LEGACY_OSD_X)) b.getInt(LEGACY_OSD_X, POS_UNSET) else POS_UNSET
    }

    fun posY(ctx: Context): Int {
        val two = int(ctx, KEY_POS_Y, POS_UNSET)
        if (two != POS_UNSET) return two
        val b = legacyBrightness(ctx)
        return if (b.contains(LEGACY_OSD_Y)) b.getInt(LEGACY_OSD_Y, POS_UNSET) else POS_UNSET
    }

    /** 存卡片位置。⚠️ 传的是**窗口坐标** `params.x/y`，不是屏幕坐标 */
    fun savePos(ctx: Context, x: Int, y: Int) {
        sp(ctx).edit().putInt(KEY_POS_X, x).putInt(KEY_POS_Y, y).apply()
    }

    /** 「复位位置」—— 下次挂卡片时回到默认的右下角 */
    fun clearPos(ctx: Context) {
        sp(ctx).edit().remove(KEY_POS_X).remove(KEY_POS_Y).apply()
    }

    // ------------------------------------------------------------------ ★★★ 一次性迁移

    /**
     * 把两个旧文件里的键**一次性**搬进 [FILE]。**幂等**（有 flag 就直接返回）。
     *
     * ⚠️ **必须在任何读之前调用** —— 本服务在 `TntgoBatteryService.onStartCommand` 第一句调它。
     *
     * ### 顺序（H6）：先读旧 → 写新 → **写成功才记 flag**
     *
     * | 顺序 | 中途失败会怎样 |
     * |---|---|
     * | ✅ **写值 → 置 flag** | 下次启动重来一次，**幂等无损** |
     * | ⛔ 置 flag → 写值 | 下次看到 flag 就跳过 ⇒ ★ **旧数据永久读不回来**（新文件是空的） |
     *
     * ### ★ 台账字段用「逐条 put」而不是「整串重新解析」
     *
     * `cap.samples` / `bkl.samples` 是 `"t;v;t;v"` 这类字符串，
     * 由 [TntgoCapacity] / [TntgoBklProfile] 自己解析。
     * 这里**不解析、不重排、不格式化** —— 只把原值搬过去。
     * ⇒ 迁移不可能改变台账语义（**搬运工不改内容**）。
     *
     * @return 本次是否真的做了迁移（false = 之前迁过，或没有旧数据可迁）
     */
    fun migrateLegacy(ctx: Context): Boolean {
        val v = sp(ctx)
        if (v.getBoolean(KEY_MIGRATED, false)) return false

        val battery = legacyBattery(ctx)
        val bright = legacyBrightness(ctx)

        // ---- ① 先把旧电量文件里**除了 flag 之外**的全部键原样搬过来
        val ed = v.edit()
        var copied = 0
        for ((k, value) in battery.all) {
            if (k == KEY_MIGRATED) continue
            when (value) {
                is Int -> ed.putInt(k, value)
                is Long -> ed.putLong(k, value)
                is Float -> ed.putFloat(k, value)
                is Boolean -> ed.putBoolean(k, value)
                is String -> ed.putString(k, value)
                // 其它类型（Set<String> 等）本工程未使用 —— 显式记录并跳过，不猜
                else -> Log.w(TAG, "迁移：跳过未知类型的键 $k（${value?.javaClass?.simpleName}）")
            }
            copied++
        }

        // ---- ② 亮度侧的 OSD 坐标 → ui.pos.*（**只在没有更高优先级的来源时**）
        //
        // 优先级：电量侧 ui.pos.*（①已搬） > 亮度侧 osd_x/y > 默认位置
        val hasCardPos = battery.contains(KEY_POS_X) || battery.contains(KEY_POS_Y)
        var posFromOsd = false
        if (!hasCardPos && bright.contains(LEGACY_OSD_X) && bright.contains(LEGACY_OSD_Y)) {
            ed.putInt(KEY_POS_X, bright.getInt(LEGACY_OSD_X, POS_UNSET))
            ed.putInt(KEY_POS_Y, bright.getInt(LEGACY_OSD_Y, POS_UNSET))
            posFromOsd = true
        }

        // ---- ③ ★★ 开关状态采纳：`mode_mods.xml` 的键是 `on:<MOD_ID>`
        //
        // 新 MOD_ID `tntgo.status` 在那个文件里**没有键**
        // ⇒ 宿主会回落到 manifest 的 `MOD_ENABLED_BY_DEFAULT=false`
        // ⇒ ★★ **功能装上了却是【关】的，而且没有任何提示**
        //    （用户会以为"合并把功能弄丢了"）。
        //
        // ⇒ 把两个旧 id 的既有意愿合并过来（**任一为 true 就 true**）：
        //    用户本来就开着它们，合并**不该**表现为"功能没了"。
        val mods = ctx.applicationContext.getSharedPreferences(MODS_SP, Context.MODE_PRIVATE)
        val newKey = MODS_KEY_PREFIX + MOD_ID
        val already = mods.getBoolean(newKey, false)
        val inherited = mods.getBoolean(MODS_KEY_PREFIX + LEGACY_ID_BATTERY, false) ||
            mods.getBoolean(MODS_KEY_PREFIX + LEGACY_ID_BRIGHTNESS, false)
        val adopt = !already && inherited
        if (adopt) {
            // ⚠️ 这也是**宿主拥有的文件**：写它等于"替用户把开关打开"。
            //    只在【旧状态明确为 true】时才写 —— 绝不无中生有地打开一个功能。
            mods.edit().putBoolean(newKey, true).commit()
        }

        // ---- ④ 置 flag ＋ 提交（★ commit 是同步的，能拿到成败）
        ed.putBoolean(KEY_MIGRATED, true)
        val ok = ed.commit()
        if (!ok) {
            // ⚠️ 提交失败 ⇒ **flag 也没写进去** ⇒ 下次启动会重来（这正是我们要的）
            Log.w(TAG, "⚠️ prefs 迁移提交失败（下次启动会重试，数据未丢）")
            return false
        }

        Log.i(
            TAG,
            "★ prefs 迁移完成：$LEGACY_BATTERY(${battery.all.size} 键) → $FILE 共搬 $copied 键" +
                (if (posFromOsd) " ＋ 亮度侧 OSD 坐标已接为卡片位置" else "") +
                "；开关采纳 $newKey=$adopt（旧：$inherited，原有：$already）"
        )
        return true
    }
}
