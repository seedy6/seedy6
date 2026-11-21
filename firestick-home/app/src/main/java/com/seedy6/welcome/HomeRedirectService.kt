package com.seedy6.welcome

import android.accessibilityservice.AccessibilityService
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.SystemClock
import android.view.accessibility.AccessibilityEvent

/**
 * Fire OS always sends the Home button to Amazon's launcher. When this service is switched
 * on, it notices Amazon's home screen appearing and brings Welcome Home to the front.
 *
 * Fire OS gives apps no other sign of a Home press: the key filter and the "homekey" broadcast
 * both stay silent on the Fire Stick 4K Max (checked 2026-11-21). So a press of Home when the Fire
 * TV home screen is already in front cannot be noticed.
 *
 * It also brings Welcome Home to the front when the Fire Stick wakes up (the TV was switched on).
 * Fire OS does not always show its launcher again at that moment, so the launcher alone is not a
 * reliable sign.
 *
 * It hears window changes of all apps, but only uses the package name: the launcher's to redirect,
 * any other app's to end a "Fire TV home" pause.
 */
class HomeRedirectService : AccessibilityService() {
    private var wokeAt = 0L

    private val screen = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            // Going to sleep ends a "Fire TV home" pause: the next switch-on starts on Welcome Home.
            HomePrefs.setRedirectPaused(context, false)
            if (intent.action != Intent.ACTION_SCREEN_ON) return
            wokeAt = SystemClock.elapsedRealtime()
            HomePrefs.note(context, "wake")
            open(MainActivity.REASON_WAKE)
        }
    }

    override fun onServiceConnected() {
        connected = true
        HomePrefs.note(this, "connected")
        registerReceiver(screen, IntentFilter(Intent.ACTION_SCREEN_ON).apply { addAction(Intent.ACTION_SCREEN_OFF) })
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent) {
        if (event.eventType != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) return
        val pkg = event.packageName?.toString() ?: return
        if (pkg !in STOCK_LAUNCHERS) {
            // The user asked for the Fire TV home screen and has now opened something from it: the
            // visit is over, so the next press of Home leads to Welcome Home again.
            if (pkg !in NOT_AN_APP && pkg != packageName && HomePrefs.pausedForMs(this) > PAUSE_SETTLE_MS) {
                HomePrefs.setRedirectPaused(this, false)
            }
            return
        }
        if (HomePrefs.isRedirectPaused(this)) return // the user asked for the Fire TV home screen
        HomePrefs.note(this, "redirect")
        // The launcher showing up right after a wake is part of switching on, not a press of Home.
        val waking = SystemClock.elapsedRealtime() - wokeAt < WAKE_WINDOW_MS
        open(if (waking) MainActivity.REASON_WAKE else MainActivity.REASON_HOME)
    }

    private fun open(reason: String) {
        startActivity(
            Intent(this, MainActivity::class.java)
                .putExtra(MainActivity.EXTRA_REASON, reason)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT)
        )
    }

    override fun onInterrupt() {}

    override fun onDestroy() {
        connected = false
        try { unregisterReceiver(screen) } catch (e: IllegalArgumentException) { /* never connected */ }
        super.onDestroy()
    }

    companion object {
        private val STOCK_LAUNCHERS = setOf("com.amazon.tv.launcher", "com.amazon.firehomestarter")
        // Windows of the system itself (volume, dialogs) are not "the user opened an app".
        private val NOT_AN_APP = setOf("android", "com.android.systemui")
        private const val WAKE_WINDOW_MS = 20_000L
        // Windows still changing while the Fire TV home screen comes up do not end the pause.
        private const val PAUSE_SETTLE_MS = 3_000L

        /** True while Fire OS has this service running (it is in the same process as the rest of the app). */
        @Volatile var connected = false
            private set
    }
}
