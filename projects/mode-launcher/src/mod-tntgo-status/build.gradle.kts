plugins {
    id("com.android.library")
    id("org.jetbrains.kotlin.android")
}

// ★★★★ AU（三合一状态卡片）：**`mod-tntgo-battery` ＋ `mod-tntgo-brightness` 的合并体**。
//
// 目标：TNT 屏上**只有一个悬浮窗**，同时显示 亮度 ／ 电量 ／ 网络。
//
// ⚠️ 为什么必须并到一个模块（不能靠"两个窗拼一起"）：
//    `app` 的 `LayerManager.kt:13` 写着 —— **每个 mod 在自己进程里 addView，
//    宿主碰不到别人的 Window 对象** ⇒ 单窗的**唯一**实现路径就是一个进程持窗。
//
// ⚠️⚠️ 本模块落地时**必须同时**处理的三件事（AU 计划 §2 表，都是"猜错就静默丢数据"）：
//   ① `MOD_ID` 由 `tntgo.battery` / `tntgo.brightness` 并为 **`tntgo.status`**
//   ② **两个 prefs 文件都要迁移**（`tntgo_battery.xml` ＋ `brightness_prefs.xml`）
//   ③ ★ **无障碍组件名会变** ⇒ 用户必须**手动重开一次**无障碍授权（只能人点）
android {
    namespace = "com.shware.mode.mod.tntgo"
    compileSdk = 35

    defaultConfig {
        minSdk = 29          // 坚果 Pro 3 / Android 10
        targetSdk = 35
    }

    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")

    // ★★★★ 任务 AS3b：串口**唯一 owner**（电量与亮度的底层都在这里）。
    //   ⚠️ 本模块**不直接依赖 usb-serial-for-android** —— 那是"唯一 owner"的
    //      **编译期表达**：拿不到 `UsbSerialPort`，就不可能再有人偷偷 `openDevice`。
    implementation(project(":tntgo-serial"))
}
