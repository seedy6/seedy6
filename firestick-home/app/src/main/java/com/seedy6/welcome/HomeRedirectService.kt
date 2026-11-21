package com.seedy6.welcome

import android.accessibilityservice.AccessibilityService
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.KeyEvent
import android.view.accessibility.AccessibilityEvent

/**
 * Fire OS always sends the Home button to Amazon's launcher. When this service is switched
 * on, it notices Amazon's home screen appearing and brings Welcome Home to the front.
 * The package filter in res/xml/home_redirect_service.xml means it only hears about the
 * stock launcher, nothing else on the device.
 *
 * It also brings Welcome Home to the front when the Fire Stick wakes up (the TV was switched on).
 * Fire OS does not always show its launcher again at that moment, so the launcher alone is not a
 * reliable sign.
 *
 * And it hears the Home button itself. A press of Home already on the Fire TV home screen changes
 * no window, so only the press says that the user wants to go back to Welcome Home. Two signals are
 * used, because Fire OS may keep either one to itself: the key (key filtering), and the
 * "close system dialogs, reason homekey" broadcast that Android sends on every press of Home.
 */
class HomeRedirectService : AccessibilityService() {
    private var wokeAt = 0L
    private var homeOpenedAt = 0L
    private val handler = Handler(Looper.getMainLooper())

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

    private val homeSignal = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.getStringExtra("reason") != "homekey") return // also sent for other system keys
            HomePrefs.note(context, "homesignal")
            homePressed()
        }
    }

    override fun onServiceConnected() {
        connected = true
        HomePrefs.note(this, "connected")
        registerReceiver(screen, IntentFilter(Intent.ACTION_SCREEN_ON).apply { addAction(Intent.ACTION_SCREEN_OFF) })
        try {
            @Suppress("DEPRECATION")
            registerReceiver(homeSignal, IntentFilter(Intent.ACTION_CLOSE_SYSTEM_DIALOGS))
        } catch (e: RuntimeException) { /* this Fire OS refuses it: the other signals remain */ }
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent) {
        if (event.eventType != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) return
        val pkg = event.packageName?.toString() ?: return
        if (pkg !in STOCK_LAUNCHERS) return
        if (HomePrefs.isRedirectPaused(this)) return // the user asked for the Fire TV home screen
        HomePrefs.note(this, "redirect")
        // The launcher showing up right after a wake is part of switching on, not a press of Home.
        val waking = SystemClock.elapsedRealtime() - wokeAt < WAKE_WINDOW_MS
        open(if (waking) MainActivity.REASON_WAKE else MainActivity.REASON_HOME)
    }

    /** Keys are only looked at, never taken: Fire OS still does its own Home handling and long-press menu. */
    override fun onKeyEvent(event: KeyEvent): Boolean {
        val shortPress = event.eventTime - event.downTime < LONG_PRESS_MS
        if (event.keyCode == KeyEvent.KEYCODE_HOME && event.action == KeyEvent.ACTION_UP && shortPress) {
            HomePrefs.note(this, "homekey")
            homePressed()
        }
        return false
    }

    private fun homePressed() {
        // Home always leads to Welcome Home, also from the Fire TV home screen the user asked for.
        HomePrefs.setRedirectPaused(this, false)
        // A press that woke the Fire Stick is part of switching on: the waiting screen stays.
        val waking = SystemClock.elapsedRealtime() - wokeAt < WAKE_PRESS_MS
        val reason = if (waking) MainActivity.REASON_WAKE else MainActivity.REASON_HOME
        // Fire OS answers the press with its launcher, sooner or later: open after it, twice, so that
        // Welcome Home ends up on top either way.
        for (delay in HOME_OPEN_DELAYS_MS) handler.postDelayed({ open(reason) }, delay)
    }

    private fun open(requested: String) {
        // One press of Home can arrive twice (the key, and the launcher it brings up): the second
        // still puts Welcome Home on top, but must not count as a second press.
        var reason = requested
        if (reason == MainActivity.REASON_HOME) {
            val now = SystemClock.elapsedRealtime()
            if (now - homeOpenedAt < SAME_PRESS_MS) reason = MainActivity.REASON_REPEAT else homeOpenedAt = now
        }
        startActivity(
            Intent(this, MainActivity::class.java)
                .putExtra(MainActivity.EXTRA_REASON, reason)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT)
        )
    }

    override fun onInterrupt() {}

    override fun onDestroy() {
        connected = false
        handler.removeCallbacksAndMessages(null)
        for (r in listOf(screen, homeSignal)) {
            try { unregisterReceiver(r) } catch (e: IllegalArgumentException) { /* was not registered */ }
        }
        super.onDestroy()
    }

    companion object {
        private val STOCK_LAUNCHERS = setOf("com.amazon.tv.launcher", "com.amazon.firehomestarter")
        private const val WAKE_WINDOW_MS = 20_000L
        private const val WAKE_PRESS_MS = 3_000L
        private const val LONG_PRESS_MS = 500L
        private val HOME_OPEN_DELAYS_MS = longArrayOf(350L, 1200L)
        private const val SAME_PRESS_MS = 1500L

        /** True while Fire OS has this service running (it is in the same process as the rest of the app). */
        @Volatile var connected = false
            private set
    }
}
