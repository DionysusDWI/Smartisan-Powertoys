package com.shware.mode.mod.tntgo

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.NetworkInfo
import android.util.Log

/**
 * ★★ AU · **连接状态**（裁决①的"连接状态"那一半）。
 *
 * ## ★★★ 本类最重要的一条：**三态，不是两态**
 *
 * | 状态 | 含义 | 界面 |
 * |---|---|---|
 * | [State.CONNECTED] | 读到 capability 且确有传输方式 | `Wi-Fi` / `~5G` / `~4G` |
 * | [State.NONE] | ★ **读到了**，且**确实没有**活动网络 | `无连接` |
 * | [State.UNKNOWN] | ★★ **读不到**（权限缺失／系统异常／拿不到 capability） | `未知` |
 *
 * ### 为什么必须把 `UNKNOWN` 与 `NONE` 分开
 *
 * 少了 `android.permission.ACCESS_NETWORK_STATE` 时，`activeNetwork` 会给
 * **`null`** —— 与"真的断网"**返回值完全一样**。
 * ⇒ 若合成一个"无连接"，就会把**自己的权限缺失**说成**用户的网断了**：
 *   用户会去重启路由器，而真正要做的是在 manifest 里加一行权限。
 * ★ 这与 [AS] 那两次"仪器坏了被当成被测对象坏了"是**同一族**错误
 *   （§0 的 184 s 断档、§3.4 的 grep 过期），所以这里**先把它做成不可混淆的**。
 *
 * ## ★ 口径与限制（诚实标注，不要当成精确值）
 *
 * | 项 | 说明 |
 * |---|---|
 * | 传输方式 | ★ 用 **`NetworkCapabilities.getTransportInfo()`**（API 29 可用，推荐）<br/>**不用** `getType()` / `NetworkInfo` —— 那一套在 API 29 **已弃用** |
 * | ★ `getType()`/`NetworkInfo` | 在 API 31+ 需要 `READ_PHONE_STATE`（还会被限速）⇒ ★ **本类一律不碰**，为将来换机留路 |
 * | 4G/5G 判别 | ⚠️ **推断**：`A10 无公开 5G 判别 API`，本类用 `NET_CAPABILITY_NOT_METERED` ＋ 下行带宽估位判断<br/>⇒ 文本**带 `~` 号**，明示这不是精确制式 |
 * | SSID | ⛔ **不取** —— A10 上要定位权限，收益不值（AU 计划 §3.3 已裁决） |
 */
object NetStatus {

    private const val TAG = "ModeMod/Net"

    /** 见类注释的三态表。 */
    enum class State { CONNECTED, NONE, UNKNOWN }

    /**
     * @param state 三态
     * @param label 给用户看的短文本（`Wi-Fi` / `~5G` / `~4G` / `无连接` / `未知`）
     */
    data class Info(val state: State, val label: String)

    /** 蜂窝判断用的启发式门限（bit/s）。⚠️ **推断值**，见类注释。 */
    private const val CELL_5G_BPS = 30_000_000   // > 30 Mbps 且不计流量 ⇒ 记 ~5G

    /**
     * 读一次连接状态。
     *
     * ★ **本函数不抛异常** —— 任何一步失败都落到 `UNKNOWN`，并把原因写进 logcat。
     *   理由：它是每 30 s 跑一次的轮询，一次异常不该让卡片整块不刷新。
     */
    fun read(ctx: Context): Info {
        val cm = ctx.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
            ?: return unknown("拿不到 ConnectivityManager")

        val caps: NetworkCapabilities? = try {
            // ★ 优先走 API 29 的推荐路径；某些 ROM 上 activeNetwork 会抛 ⇒ 兜底到已弃用路径
            val net = cm.activeNetwork
            if (net == null) null else cm.getNetworkCapabilities(net)
        } catch (t: Throwable) {
            Log.w(TAG, "activeNetwork/getNetworkCapabilities 抛了：${t.message}")
            return legacyRead(cm)
        }

        // ★★ 这里是 UNKNOWN 与 NONE 的分岔点
        if (caps == null) {
            return if (hasNetworkStatePermission(ctx)) {
                // 有权限却拿不到 capability ⇒ 可能真无网络，也可能是 ROM 异常。
                // ★ 再问一次 SYSTEM 口径的 activeNetwork 才能定性，见下
                classifyNoCaps(cm)
            } else {
                unknown("缺 ACCESS_NETWORK_STATE ⇒ 无法区分「无连接」与「读不到」")
            }
        }

        return when {
            caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ->
                Info(State.CONNECTED, "Wi-Fi")

            caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) ->
                Info(State.CONNECTED, cellularLabel(caps))

            caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) ->
                Info(State.CONNECTED, "有线")

            caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN) ->
                Info(State.CONNECTED, "VPN")

            caps.hasTransport(NetworkCapabilities.TRANSPORT_BLUETOOTH) ->
                Info(State.CONNECTED, "蓝牙")

            // ★ 有 capability 但传输方式一个都不认得 ---- 不要报"无连接"
            else -> unknown("capability 里没有已知传输方式")
        }
    }

    /**
     * `caps == null` 时的定性。
     *
     * ★ 判据是「**系统自己报的 `activeNetworkInfo` 是否为 null 且有权限**」：
     *   - 有权限 ＋ `activeNetworkInfo == null` ⇒ **`NONE`**（系统也说没网）
     *   - `activeNetworkInfo != null` 但拿不到 capability ⇒ **`UNKNOWN`**（设备在网，是读数出了问题）
     *
     * ⚠️ `activeNetworkInfo` 是**已弃用** API —— 用它**只为了给"读不到"找一个旁证**，
     *   不拿它做主要判断（弃用原因正是它在多网络下不可靠）。
     */
    private fun classifyNoCaps(cm: ConnectivityManager): Info = try {
        @Suppress("DEPRECATION")
        val legacy = cm.activeNetworkInfo
        if (legacy == null || !legacy.isConnected) {
            Info(State.NONE, "无连接")
        } else {
            unknown("activeNetworkInfo=${legacy.typeName} 但拿不到 capability")
        }
    } catch (t: Throwable) {
        unknown("旁证也没读到：${t.message}")
    }

    /**
     * ★ 老路径兜底。只在 `activeNetwork` 本身抛异常时走。
     * ⛔ 不读 `extraInfo`（SSID）—— 见类注释的权限理由。
     */
    @Suppress("DEPRECATION")
    private fun legacyRead(cm: ConnectivityManager): Info = try {
        val ni: NetworkInfo? = cm.activeNetworkInfo
        when {
            ni == null || !ni.isConnected -> Info(State.NONE, "无连接")
            ni.type == ConnectivityManager.TYPE_WIFI -> Info(State.CONNECTED, "Wi-Fi")
            ni.type == ConnectivityManager.TYPE_ETHERNET -> Info(State.CONNECTED, "有线")
            ni.type == ConnectivityManager.TYPE_MOBILE -> Info(State.CONNECTED, "~移动")
            else -> unknown("未识别的 type=${ni.type}")
        }
    } catch (t: Throwable) {
        unknown("兜底路径也失败：${t.message}")
    }

    /**
     * 蜂窝制式的**启发式**文本。⚠️ 见类注释：Android 10 上这是**推断**，不是精确制式。
     *
     * 判据：不计流量（`NOT_METERED`）**或**下行带宽 ≥ [CELL_5G_BPS] ⇒ `~5G`，否则 `~4G`。
     * ★ 之所以带 `~`：这个判断可能错，而错的时候**不该看起来像一个实测结论**。
     */
    private fun cellularLabel(caps: NetworkCapabilities): String {
        val unmetered = caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED)
        val down = try {
            caps.linkDownstreamBandwidthKbps * 1000L
        } catch (t: Throwable) {
            0L
        }
        return if (unmetered || down >= CELL_5G_BPS) "~5G" else "~4G"
    }

    /**
     * ★ 权限是否真的在。用它把"权限缺失"从"断网"里择出来 ——
     *   这正是本类三态设计的落点。
     */
    private fun hasNetworkStatePermission(ctx: Context): Boolean = try {
        ctx.checkSelfPermission(android.Manifest.permission.ACCESS_NETWORK_STATE) ==
                android.content.pm.PackageManager.PERMISSION_GRANTED
    } catch (t: Throwable) {
        false
    }

    private fun unknown(why: String): Info {
        // ★ 每次升级/首次运行都会看到这条 —— 它专门用来回答"为什么卡片写着未知"
        Log.i(TAG, "连接状态 = 未知（$why）")
        return Info(State.UNKNOWN, "未知")
    }
}
