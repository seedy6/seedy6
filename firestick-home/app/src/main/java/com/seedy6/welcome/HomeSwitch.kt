package com.seedy6.welcome

import android.content.ComponentName
import android.content.Context
import android.content.pm.PackageManager
import android.os.Handler
import android.os.Looper
import android.provider.Settings

/**
 * The Home-button redirect is an accessibility service, switched on through secure settings.
 * Fire OS doesn't list it in its menus and can clear it (e.g. on restart), so once the user has
 * granted WRITE_SECURE_SETTINGS over ADB, the app switches it back on itself.
 */
object HomeSwitch {
    private fun service(context: Context) = ComponentName(context, HomeRedirectService::class.java)

    private fun enabledList(context: Context): List<String> =
        (Settings.Secure.getString(context.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES) ?: "")
            .split(':').filter { it.isNotBlank() && it != "null" }

    fun isOn(context: Context): Boolean {
        val mine = service(context)
        return enabledList(context).any { ComponentName.unflattenFromString(it) == mine }
    }

    fun canSwitchOn(context: Context) =
        context.checkCallingOrSelfPermission(android.Manifest.permission.WRITE_SECURE_SETTINGS) ==
            PackageManager.PERMISSION_GRANTED

    /** Turns the redirect on if it's off and we're allowed to. Returns whether it's on afterwards. */
    fun ensureOn(context: Context): Boolean {
        if (isOn(context)) return true
        if (!canSwitchOn(context)) return false
        return try {
            write(context, enabledList(context) + service(context).flattenToString())
            HomePrefs.note(context, "repair")
            isOn(context)
        } catch (e: SecurityException) {
            false
        }
    }

    private fun write(context: Context, list: List<String>) {
        val resolver = context.contentResolver
        Settings.Secure.putString(resolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES, list.joinToString(":"))
        Settings.Secure.putInt(resolver, Settings.Secure.ACCESSIBILITY_ENABLED, 1)
    }

    /**
     * ensureOn, and one more case: the setting says "on" but Fire OS is not running the service.
     * Then the setting is switched off and on again, which makes Fire OS start it.
     */
    fun repair(context: Context) {
        val app = context.applicationContext
        if (!isOn(app) || HomeRedirectService.connected || !canSwitchOn(app)) { ensureOn(app); return }
        try {
            val mine = service(app)
            write(app, enabledList(app).filter { ComponentName.unflattenFromString(it) != mine })
        } catch (e: SecurityException) {
            return
        }
        Handler(Looper.getMainLooper()).postDelayed({ ensureOn(app) }, 1500)
    }
}
