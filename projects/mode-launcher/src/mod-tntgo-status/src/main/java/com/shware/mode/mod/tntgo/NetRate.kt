package com.shware.mode.mod.tntgo

/**
 * ★★ AU · **上下行速率（差分计算）** —— 纯逻辑，**不依赖任何 Android 类型**。
 *
 * ## 为什么把它单独拆出来
 *
 * 它是本任务里**唯一可以离线证明正确性**的一块：把「取计数器的时刻」与
 * 「取到的字节数」当作参数交进来，于是三条**反例**（见下）在**没有设备**时就能跑。
 * ⇒ 后面合并模块时，就不必同时怀疑"合并错了"和"速率算错了"两件事。
 *   （同 [AS §4]「先修好、再重构」那条纪律。）
 *
 * ## ★★★ 三条必须挡住的反例（每一条都对应一种**看起来正常**的错值）
 *
 * | # | 情形 | 错误做法会给什么 | 本实现 |
 * |---|---|---|---|
 * | **1** | 第一拍（没有基准） | `0 B/s` —— 伪装成"没有流量" | ★ **空值** ⇒ 界面显示 `—` |
 * | **2** | 计数器**回绕 / 设备重启**（本次 < 上次） | **负数** 或 巨大正数 | ★ 丢弃该拍，**保留上一基准**，本拍不产出速率 |
 * | **3** | 两次采样**时刻相同或倒退**（`dt <= 0`） | **除零 ⇒ Infinity/NaN** 或负数 | ★ 不产出速率，**且不更新基准** |
 *
 * ★ 另有第 4 条：`getTotalRxBytes()` 在部分设备返回 **`TrafficStats.UNSUPPORTED`（-1）**
 *   ⇒ 由 [accept] 判负挡掉。**这一点很重要**：`-1` 若被当成真实字节数，
 *   会立刻触发反例 2，表现为"网速不显示"，**看起来像功能没做**，
 *   而真实原因是这台机器不支持该计数器。
 *
 * ## 与 `mod-perfmon` 的关系（★ 不要重复造）
 *
 * `mod-perfmon` 的页脚已有 `TrafficStats` 的**累计量**（`PerfMetrics.kt:169`），
 * 但那是**累计不是速率**，且它画在**另一个进程的另一个窗**上。
 * ⇒ 本类做的是**速率**，由卡片自己的快节拍（**300–1000 ms**）驱动，
 *   ★ **不跟 30 s 的电量轮询共用节拍** —— 那会让网速 30 s 才动一次。
 *
 * @param maxStepMs ★ 单拍最大可信间隔。超过它 ⇒ 认为中间发生过**本进程不可见的
 *   计数器重置**，只重设基准、不产出速率。
 *   ★ 取 **`5000`**：刷新节拍是 **300–1000 ms 且允许偏移**（用户 2026-09-16 规定，
 *   见 AU 计划 §3.2）⇒ 5 s 已是正常节拍的 5 倍以上，只会在**进程被冻结/挂起**
 *   这类真异常上命中，不会因为一次掉帧就误判。
 */
class NetRate(private val maxStepMs: Long = 5_000L) {

    /** 本拍算出的速率。★ **不可变值对象** —— 便于断言，也避免调用方改到内部状态。 */
    data class Rate(val rxBps: Long, val txBps: Long)

    private var prevRx = 0L
    private var prevTx = 0L
    private var prevAt = 0L
    private var hasPrev = false

    /**
     * 喂一拍计数。返回值含义**必须分清**，否则界面会把"读不到"说成"没有流量"：
     *
     * | 返回 | 含义 | 界面应显示 |
     * |---|---|---|
     * | `null` | ★ **本拍无有效速率**（第一拍／回绕／时刻倒退／读数不支持／间隔过大） | `—` |
     * | `Rate(x, y)` | 有效速率，`x`/`y` **保证 ≥ 0** | 格式化后的数值 |
     *
     * ★ **绝不返回 `Rate(0, 0)` 表示"不知道"** —— `0` 是"确实没有流量"，
     *   与"读不到"是两件事（与 AU 计划 §3.3「未知 ≠ 无连接」同一条纪律）。
     */
    fun sample(rx: Long, tx: Long, atMs: Long): Rate? {
        // 反例 4：计数器不支持（UNSUPPORTED = -1）或读数异常 ⇒ 整拍作废，基准不动
        if (!accept(rx) || !accept(tx)) return null

        if (!hasPrev) {
            // 反例 1：第一拍只立基准，**不**产出速率
            rebase(rx, tx, atMs)
            return null
        }

        val dt = atMs - prevAt
        // 反例 2：计数器回绕 / 重启
        if (rx < prevRx || tx < prevTx) {
            rebase(rx, tx, atMs)
            return null
        }
        // 反例 3：时刻相同/倒退（除零护栏）。
        // ★★ 这里**必须先 rebase 再返回** —— 类注释里写的「不更新基准」指的是
        //    「不拿这一拍的字节数当基准」，**不是**「不更新时刻」。
        //    2026-09-16：本方法原先直接 `return null`，于是 `prevAt` 冻在更早的时刻，
        //    下一拍 dt 被算大 ⇒ 速率**偏小**，而且错得**像正常值**。
        //    这是 `scripts/verify_net_rate.py` 的用例 ③ 抓到的（首跑即红）。
        if (dt <= 0L) {
            rebase(rx, tx, atMs)
            return null
        }
        // 长间隔：中间可能发生过重置 ⇒ 只重设基准
        if (dt > maxStepMs) {
            rebase(rx, tx, atMs)
            return null
        }

        val rxBps = (rx - prevRx) * 1000L / dt
        val txBps = (tx - prevTx) * 1000L / dt
        rebase(rx, tx, atMs)
        return Rate(rxBps, txBps)
    }

    /**
     * ★ 本拍速率**不产出**时的降级显示 —— 与"零速率"在字面上必须可区分。
     * 单独做成常量，免得两处实现各写各的。
     */
    companion object {
        const val UNKNOWN = "—"

        /**
         * ★★ 卡片上**网络那一行**的刷新节拍（毫秒）。用户 2026-09-16 规定：
         * 「网速数据规定 **每 300 ms–1000 ms 刷新一次，允许偏移**，不要做很准确的实时数据」。
         *
         * ⇒ 取 **1000 ms**（区间上沿）：既在规定的窗口内，又是**最省的一次**。
         * ★ 之所以**不**取 300：用户明确说"不要做很准确的实时数据" ——
         *   300 ms 会让每次刷新只统计到极短窗口，数字跳得厉害、又没有更多信息。
         *
         * ⚠️ **它必须独立于电量轮询的 `POLL_MS = 30_000`** ——
         *   两者共用一个节拍会让网速 **30 s 才动一次**（那份"实时"就没了）。
         *   ⇒ 产品里是**两个独立的 handler 排程**，见 `TntgoBatteryService`。
         */
        const val REFRESH_MS = 1_000L

        /** 规定窗口的下沿。**只用于校验**，不参与排程 —— 见 [REFRESH_MS] 的取舍说明。 */
        const val REFRESH_MIN_MS = 300L

        /** 规定窗口的上沿。 */
        const val REFRESH_MAX_MS = 1_000L

        /** `TrafficStats.UNSUPPORTED` 的值。★ 不直接引用 Android 常量，保持本类可离线测。 */
        const val UNSUPPORTED = -1L

        private fun accept(b: Long): Boolean = b >= 0L

        /**
         * 把字节数格式化成**速率**文本（每拍一个单位，带 `/s`）。
         *
         * ★ 与 `PerfMetrics.bytes()` 的**关键差别**：那一个是**累计量**（`↓303M`，无时间维度），
         *   本函数是**速率**（`↓1.2M/s`）。⇒ ⛔ **不要**复用那一个，否则界面会
         *   把一个"每秒多少"说成"总共多少"。
         *
         * | 区间 | 格式 | 例 |
         * |---|---|---|
         * | `<= 1000` | `%d B/s` | `0 B/s` / `999 B/s` |
         * | `1001 .. 1 MiB-1` | `%.1fK/s` | `1.0K/s`（1024 时） |
         * | `>= 1 MiB` | `%.1fM/s` | `3.4M/s` |
         *
         * ★ 边界取 **`<= 1000`**（而非 `< 1000`）**是刻意的**：这样
         *   `1_000 B/s` 与 `1.0K/s` 的**精度**不会在半档处互相矛盾
         *   （`1000/1024 = 0.976` 会被 `%.1f` 显示成 `1.0K/s`，与 `1000 B/s` 冲突）。
         *   ⚠️ 2026-09-16：实现原先写 `< 1_000` 而文档写 `< 1000` —— 用例⑤把它抓了出来。
         *
         * ★ 负数（理论上不该出现）**显式**落到 `—`，不落入任何区间 —— 兜底不靠"想得到"。
         */
        fun format(bps: Long): String = when {
            bps < 0L -> UNKNOWN
            bps <= 1_000L -> "${bps} B/s"
            bps < 1L shl 20 -> String.format(java.util.Locale.US, "%.1fK/s", bps / 1024.0)
            else -> String.format(java.util.Locale.US, "%.1fM/s", bps / 1048576.0)
        }

        /** `↓ 1.2M/s  ↑ 96.0K/s`；两端各自可为 `—`。 */
        fun formatBoth(r: Rate?): String =
            if (r == null) "$UNKNOWN $UNKNOWN" else "↓${format(r.rxBps)}  ↑${format(r.txBps)}"
    }

    private fun rebase(rx: Long, tx: Long, atMs: Long) {
        prevRx = rx; prevTx = tx; prevAt = atMs; hasPrev = true
    }
}
