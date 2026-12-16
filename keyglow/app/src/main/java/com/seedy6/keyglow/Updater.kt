package com.seedy6.keyglow

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Build
import android.provider.Settings
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors
import java.util.zip.ZipInputStream

/**
 * Keeps Keyglow up to date from the GitHub release that CI publishes (keyglow-latest).
 *
 * Each build stamps two hashes into assets/build.json: "native" for the Android side and "web" for
 * the app itself (assets/web). Almost every change is web-only: the new web files are downloaded in
 * the background and used from the next start (or at once, if the person taps "Restart"), with no
 * reinstall. The page keeps the same address, so profiles, progress and calibration are untouched.
 *
 * When the Android side has changed, the web files can't be swapped on their own (they may need
 * native features this APK lacks), so the new APK is downloaded in the background and installed
 * when the person taps Install. On Android 12+, once Keyglow has installed itself once, later
 * updates can go through without the system asking again.
 */
class Updater(private val context: Context) {
    private val exec = Executors.newSingleThreadExecutor()
    private val prefs = context.getSharedPreferences("update", Context.MODE_PRIVATE)
    private val webDir = File(context.filesDir, "web")          // the update in use
    private val nextDir = File(context.filesDir, "web-next")    // downloaded, used from the next start
    private val apkFile = File(context.cacheDir, "keyglow-update.apk")
    val baked: JSONObject = try {
        JSONObject(context.assets.open("build.json").bufferedReader().use { it.readText() })
    } catch (e: Exception) {
        JSONObject().put("native", "dev").put("web", "dev")
    }

    /** Folder of downloaded web files to serve instead of the bundled ones, or null. Fixed for this run. */
    var activeWeb: File? = null
        private set

    /** Call once at start, before the page loads: moves a waiting update into place and picks the files to serve. */
    fun prepare() {
        if (validFor(nextDir)) {
            webDir.deleteRecursively()
            nextDir.renameTo(webDir)
        } else nextDir.deleteRecursively()
        activeWeb = if (validFor(webDir)) webDir else { webDir.deleteRecursively(); null }
        // An APK update that has been installed leaves its download behind.
        if (prefs.getString(APK_FOR, null) == baked.optString("native")) { apkFile.delete(); prefs.edit().remove(APK_FOR).apply() }
    }

    /** A file of the app, from the update in use if it has one. */
    fun webFile(relative: String): File? {
        val dir = activeWeb ?: return null
        val f = File(dir, relative).canonicalFile
        return if (f.path.startsWith(dir.canonicalPath + File.separator) && f.isFile) f else null
    }

    /** What the person is running: {native, web, version}. */
    fun current(): JSONObject {
        val web = activeWeb?.let { readMeta(it)?.optString("web") } ?: baked.optString("web")
        return JSONObject().put("native", baked.optString("native")).put("web", web)
    }

    /**
     * Checks GitHub (at most every [CHECK_EVERY_MS] unless [force]d) and downloads whatever is new.
     * Answers with a JSON object: {state: "none" | "web" | "apk" | "error", message?}.
     *   web – new app files are downloaded and will be used from the next start (or applyWeb())
     *   apk – a new APK is downloaded and ready for installApk()
     */
    fun checkForUpdates(force: Boolean, onResult: (JSONObject) -> Unit) {
        val now = System.currentTimeMillis()
        if (!force && now - prefs.getLong(LAST_CHECK, 0) < CHECK_EVERY_MS) {
            // Still tell the page about an update downloaded earlier.
            pendingState()?.let { onResult(it) }
            return
        }
        exec.execute {
            val result = try {
                val remote = JSONObject(httpText(BASE + "version.json"))
                prefs.edit().putLong(LAST_CHECK, now).apply()
                val remoteNative = remote.optString("native")
                val remoteWeb = remote.optString("web")
                when {
                    remoteNative.isNotEmpty() && remoteNative != baked.optString("native") -> {
                        if (prefs.getString(APK_FOR, null) != remoteNative || !apkFile.exists()) {
                            download(BASE + "keyglow.apk", apkFile)
                            prefs.edit().putString(APK_FOR, remoteNative).apply()
                        }
                        state("apk")
                    }
                    remoteWeb.isNotEmpty() && remoteWeb != current().optString("web") && remoteWeb != readMeta(nextDir)?.optString("web") -> {
                        downloadWeb()
                        state("web")
                    }
                    validFor(nextDir) -> state("web")
                    else -> state("none")
                }
            } catch (e: Exception) {
                state("error").put("message", e.message ?: e.javaClass.simpleName)
            }
            onResult(result)
        }
    }

    private fun pendingState(): JSONObject? = when {
        prefs.getString(APK_FOR, null).let { it != null && it != baked.optString("native") } && apkFile.exists() -> state("apk")
        validFor(nextDir) -> state("web")
        else -> null
    }

    /** Use downloaded web files now (the page is reloaded afterwards). */
    fun applyWeb(): Boolean {
        if (!validFor(nextDir)) return false
        prepare()
        return true
    }

    /** True when Android lets Keyglow install APKs (a one-time switch in Settings on Android 8+). */
    fun canInstall(): Boolean = Build.VERSION.SDK_INT < 26 || context.packageManager.canRequestPackageInstalls()

    /** Opens the Settings page where that switch is. */
    fun openInstallSettings() {
        if (Build.VERSION.SDK_INT >= 26) {
            context.startActivity(
                Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}"))
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            )
        }
    }

    /**
     * Installs the downloaded APK through Android's package installer. Android asks the person to
     * confirm unless Keyglow is allowed to update itself silently (Android 12+, after the first time).
     */
    fun installApk(onError: (String) -> Unit) {
        exec.execute {
            try {
                check(apkFile.exists()) { "The update has not been downloaded yet" }
                val installer = context.packageManager.packageInstaller
                val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
                params.setAppPackageName(context.packageName)
                if (Build.VERSION.SDK_INT >= 31) params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
                val id = installer.createSession(params)
                installer.openSession(id).use { session ->
                    session.openWrite("keyglow.apk", 0, apkFile.length()).use { out ->
                        apkFile.inputStream().use { it.copyTo(out) }
                        session.fsync(out)
                    }
                    val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
                    val callback = PendingIntent.getBroadcast(context, id, Intent(context, InstallResultReceiver::class.java), flags)
                    session.commit(callback.intentSender)
                }
            } catch (e: Exception) {
                onError(e.message ?: e.javaClass.simpleName)
            }
        }
    }

    fun shutdown() = exec.shutdownNow()

    // ---- Helpers -------------------------------------------------------------------------------------

    private fun state(s: String) = JSONObject().put("state", s)

    private fun readMeta(dir: File): JSONObject? = try {
        JSONObject(File(dir, "build.json").readText())
    } catch (e: Exception) { null }

    /** A folder of web files that is complete and was built for this exact APK. */
    private fun validFor(dir: File): Boolean {
        val meta = readMeta(dir) ?: return false
        return meta.optString("native") == baked.optString("native") && File(dir, "index.html").isFile
    }

    /** Unpacks the web files into a staging folder, then moves them to web-next in one step. */
    private fun downloadWeb() {
        val zip = File(context.cacheDir, "keyglow-web.zip")
        download(BASE + "keyglow-web.zip", zip)
        val staging = File(context.filesDir, "web-staging")
        staging.deleteRecursively()
        val root = staging.canonicalPath + File.separator
        ZipInputStream(zip.inputStream().buffered()).use { zin ->
            while (true) {
                val entry = zin.nextEntry ?: break
                val out = File(staging, entry.name).canonicalFile
                require(out.path.startsWith(root)) { "Unexpected path in update: ${entry.name}" }
                if (entry.isDirectory) out.mkdirs() else {
                    out.parentFile?.mkdirs()
                    out.outputStream().use { zin.copyTo(it) }
                }
            }
        }
        zip.delete()
        // The zip carries its own build.json; one built for a different APK is simply not used.
        require(validFor(staging)) { "The downloaded update is for a different version of the app" }
        nextDir.deleteRecursively()
        check(staging.renameTo(nextDir)) { "Couldn't move the update into place" }
    }

    private fun open(url: String): HttpURLConnection {
        val conn = URL(url).openConnection() as HttpURLConnection
        conn.connectTimeout = 15000
        conn.readTimeout = 60000
        conn.instanceFollowRedirects = true // GitHub release downloads redirect to its file CDN
        conn.setRequestProperty("Cache-Control", "no-cache")
        if (conn.responseCode >= 400) throw IllegalStateException("HTTP ${conn.responseCode} for $url")
        return conn
    }

    private fun httpText(url: String): String {
        val conn = open(url)
        try { return conn.inputStream.bufferedReader().use { it.readText() } } finally { conn.disconnect() }
    }

    private fun download(url: String, to: File) {
        val conn = open(url)
        try {
            val tmp = File(to.path + ".part")
            conn.inputStream.use { input -> tmp.outputStream().use { input.copyTo(it) } }
            to.delete()
            check(tmp.renameTo(to)) { "Couldn't save $to" }
        } finally {
            conn.disconnect()
        }
    }

    companion object {
        private const val BASE = "https://github.com/seedy6/seedy6/releases/download/keyglow-latest/"
        private const val LAST_CHECK = "last_check"
        private const val APK_FOR = "apk_for_native"
        const val CHECK_EVERY_MS = 60 * 60 * 1000L
    }
}

/**
 * Hears back from Android's package installer. When the person has to confirm, it shows the
 * system's confirmation screen; Keyglow is in front at that moment, since installing starts from a tap.
 */
class InstallResultReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                @Suppress("DEPRECATION")
                val confirm = intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT) ?: return
                confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                try { context.startActivity(confirm) } catch (e: Exception) {
                    android.util.Log.w("Keyglow", "Could not show the install confirmation", e)
                }
            }
            PackageInstaller.STATUS_SUCCESS -> android.util.Log.i("Keyglow", "Update installed")
            else -> {
                val msg = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: "Install failed"
                android.util.Log.w("Keyglow", "Update failed: $msg")
                MainActivity.instance?.notifyPage("window.__kgUpdateFailed&&window.__kgUpdateFailed(${JSONObject.quote(msg)})")
            }
        }
    }
}
