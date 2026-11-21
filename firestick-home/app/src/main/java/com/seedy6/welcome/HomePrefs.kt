package com.seedy6.welcome

import android.content.Context
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Whether the Home-button redirect is paused because the user chose to go to the Fire TV home screen,
 * and when the parts that bring Welcome Home to the front last ran (for the status read-out).
 */
object HomePrefs {
    private const val FILE = "home"
    private const val PAUSED = "redirect_paused"
    private const val PAUSED_AT = "redirect_paused_at"

    private fun prefs(context: Context) = context.getSharedPreferences(FILE, Context.MODE_PRIVATE)

    fun isRedirectPaused(context: Context) = prefs(context).getBoolean(PAUSED, false)

    fun setRedirectPaused(context: Context, paused: Boolean) {
        if (isRedirectPaused(context) == paused) return
        prefs(context).edit().putBoolean(PAUSED, paused).putLong(PAUSED_AT, System.currentTimeMillis()).apply()
    }

    /** How long the pause has lasted, or 0 when there is none. */
    fun pausedForMs(context: Context): Long =
        if (isRedirectPaused(context)) System.currentTimeMillis() - prefs(context).getLong(PAUSED_AT, 0) else 0

    /** Remembers that [event] ("boot", "wake", "redirect", "connected", "repair") happened now. */
    fun note(context: Context, event: String) {
        prefs(context).edit().putLong("at_$event", System.currentTimeMillis()).apply()
    }

    /** When [event] last happened, e.g. "Sat 21 Nov 18:02", or "never". */
    fun lastTime(context: Context, event: String): String {
        val at = prefs(context).getLong("at_$event", 0)
        return if (at == 0L) "never" else SimpleDateFormat("EEE d MMM HH:mm", Locale.UK).format(Date(at))
    }
}
