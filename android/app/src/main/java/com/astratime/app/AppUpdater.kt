package com.astratime.app

import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.URL
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

object AppUpdater {

    private const val UPDATES_SUBDIR = "updates"
    private const val APK_FILENAME = "klu-time-update.apk"
    private const val PART_FILENAME = "klu-time-update.apk.part"
    private const val PREFS_NAME = "klu_time_update_prefs"
    private const val KEY_REQ_VERSION_NAME = "required_version_name"
    private const val KEY_REQ_VERSION_CODE = "required_version_code"
    private const val KEY_REQ_BUILD_ID = "required_build_id"
    private const val KEY_REQ_BUILT_AT = "required_built_at"
    private const val KEY_LIVE_WEB_VERSION_NAME = "live_web_version_name"
    private const val KEY_LIVE_WEB_BUILD_ID = "live_web_build_id"
    private const val MAX_REDIRECTS = 5
    private const val CONNECT_TIMEOUT_MS = 20_000
    private const val READ_TIMEOUT_MS = 30_000
    private const val MAX_APK_BYTES = 250L * 1024L * 1024L // 250 MB safety cap

    private val executor = Executors.newSingleThreadExecutor()
    private val checkExecutor = Executors.newSingleThreadExecutor()
    private val isDownloading = AtomicBoolean(false)

    @Volatile
    private var lastVerifiedVersionCode: Long = 0L

    data class InstalledVersion(
        val versionCode: Long,
        val versionName: String,
        val canInstallPackages: Boolean,
        val packageName: String
    )

    fun getInstalledVersion(context: Context): InstalledVersion {
        val pm = context.packageManager
        val info: PackageInfo = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            pm.getPackageInfo(
                context.packageName,
                android.content.pm.PackageManager.PackageInfoFlags.of(0)
            )
        } else {
            @Suppress("DEPRECATION")
            pm.getPackageInfo(context.packageName, 0)
        }
        val code = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            info.longVersionCode
        } else {
            @Suppress("DEPRECATION")
            info.versionCode.toLong()
        }
        val canInstall = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            pm.canRequestPackageInstalls()
        } else {
            true
        }
        return InstalledVersion(
            versionCode = code,
            versionName = info.versionName ?: "1.0.0",
            canInstallPackages = canInstall,
            packageName = context.packageName
        )
    }

    private fun compareVersionNames(aRaw: String, bRaw: String): Int {
        fun parse(v: String): List<Int> =
            v.trim().removePrefix("v").removePrefix("V")
                .split('.')
                .map { part -> Regex("^\\d+").find(part)?.value?.toIntOrNull() ?: 0 }
        val a = parse(aRaw)
        val b = parse(bRaw)
        val maxLen = maxOf(a.size, b.size)
        for (i in 0 until maxLen) {
            val av = a.getOrElse(i) { 0 }
            val bv = b.getOrElse(i) { 0 }
            if (av != bv) return if (av < bv) -1 else 1
        }
        return 0
    }

    /** Records the live web app version currently running inside the Android WebView. */
    fun reportRunningWebVersion(context: Context, versionName: String, buildId: String) {
        val cleanName = versionName.trim().removePrefix("v").removePrefix("V")
        val cleanBuild = buildId.trim()
        if (cleanName.isEmpty() || cleanBuild.isEmpty() || cleanBuild.equals("dev", ignoreCase = true)) return
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit()
            .putString(KEY_LIVE_WEB_VERSION_NAME, cleanName)
            .putString(KEY_LIVE_WEB_BUILD_ID, cleanBuild)
            .commit()
    }

    private fun getEffectiveRunningVersionName(context: Context): String {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val liveName = prefs.getString(KEY_LIVE_WEB_VERSION_NAME, "")?.trim() ?: ""
        if (liveName.isNotEmpty()) return liveName
        return getInstalledVersion(context).versionName
    }

    fun saveRequiredVersion(
        context: Context,
        versionName: String,
        versionCode: Long,
        buildId: String = "",
        builtAt: String = ""
    ) {
        val cleanName = versionName.trim().removePrefix("v").removePrefix("V")
        val cleanBuild = buildId.trim()
        val cleanBuiltAt = builtAt.trim()
        if (cleanName.isEmpty() && versionCode <= 0L && cleanBuild.isEmpty()) return
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val existingName = prefs.getString(KEY_REQ_VERSION_NAME, "") ?: ""
        val existingCode = prefs.getLong(KEY_REQ_VERSION_CODE, 0L)
        val existingBuild = prefs.getString(KEY_REQ_BUILD_ID, "") ?: ""
        val existingBuiltAt = prefs.getString(KEY_REQ_BUILT_AT, "") ?: ""

        var nextName = existingName
        var nextCode = existingCode
        var nextBuild = existingBuild
        var nextBuiltAt = existingBuiltAt

        val semverCmp = if (cleanName.isNotEmpty() && existingName.isNotEmpty()) {
            compareVersionNames(existingName, cleanName)
        } else if (cleanName.isNotEmpty()) {
            -1
        } else {
            1
        }

        if (semverCmp < 0) {
            nextName = cleanName
            if (cleanBuild.isNotEmpty()) nextBuild = cleanBuild
            if (cleanBuiltAt.isNotEmpty()) nextBuiltAt = cleanBuiltAt
        } else if (semverCmp == 0) {
            if (cleanBuild.isNotEmpty() && cleanBuild != existingBuild) {
                nextBuild = cleanBuild
            }
            if (cleanBuiltAt.isNotEmpty() && cleanBuiltAt > existingBuiltAt) {
                nextBuiltAt = cleanBuiltAt
            }
        }
        if (versionCode > existingCode) {
            nextCode = versionCode
        }
        prefs.edit()
            .putString(KEY_REQ_VERSION_NAME, nextName)
            .putLong(KEY_REQ_VERSION_CODE, nextCode)
            .putString(KEY_REQ_BUILD_ID, nextBuild)
            .putString(KEY_REQ_BUILT_AT, nextBuiltAt)
            .commit()
    }

    fun getRequiredVersionJson(context: Context): String {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val reqName = prefs.getString(KEY_REQ_VERSION_NAME, "") ?: ""
        val reqCode = prefs.getLong(KEY_REQ_VERSION_CODE, 0L)
        val reqBuild = prefs.getString(KEY_REQ_BUILD_ID, "") ?: ""
        val reqBuiltAt = prefs.getString(KEY_REQ_BUILT_AT, "") ?: ""
        return JSONObject().apply {
            put("versionName", reqName)
            put("versionCode", reqCode)
            put("buildId", reqBuild)
            put("builtAt", reqBuiltAt)
        }.toString()
    }

    fun isOutdatedBySavedPrefs(context: Context): Boolean {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val reqName = prefs.getString(KEY_REQ_VERSION_NAME, "") ?: ""
        val reqBuild = prefs.getString(KEY_REQ_BUILD_ID, "") ?: ""
        if (reqName.isEmpty() && reqBuild.isEmpty()) return false
        val runningName = getEffectiveRunningVersionName(context)
        val runningBuild = prefs.getString(KEY_LIVE_WEB_BUILD_ID, "")?.trim() ?: ""
        if (reqName.isNotEmpty()) {
            val cmp = compareVersionNames(runningName, reqName)
            if (cmp < 0) return true
            if (cmp > 0) return false
        }
        if (reqBuild.isNotEmpty() && !reqBuild.equals("dev", ignoreCase = true) && runningBuild.isNotEmpty() && runningBuild != reqBuild) {
            return true
        }
        return false
    }

    private fun readFirebasePublicConfig(context: Context): Triple<String, String, String>? {
        return try {
            val raw = context.assets.open("www/firebase-config.json").bufferedReader().use { it.readText() }
            val json = JSONObject(raw)
            val projectId = json.optString("projectId", "").trim()
            val databaseId = json.optString("firestoreDatabaseId", "").trim()
            val apiKey = json.optString("apiKey", "").trim()
            if (projectId.isEmpty() || databaseId.isEmpty() || apiKey.isEmpty()) null
            else Triple(projectId, databaseId, apiKey)
        } catch (_: Exception) {
            null
        }
    }

    private fun fetchFirestoreDocFields(
        projectId: String,
        databaseId: String,
        apiKey: String,
        docPath: String
    ): JSONObject? {
        var conn: HttpURLConnection? = null
        return try {
            val encProject = java.net.URLEncoder.encode(projectId, "UTF-8")
            val encDb = java.net.URLEncoder.encode(databaseId, "UTF-8")
            val encKey = java.net.URLEncoder.encode(apiKey, "UTF-8")
            val urlStr = "https://firestore.googleapis.com/v1/projects/$encProject/databases/$encDb/documents/$docPath?key=$encKey"
            conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                connectTimeout = 6_000
                readTimeout = 6_000
                requestMethod = "GET"
                useCaches = false
                setRequestProperty("Cache-Control", "no-cache, no-store, must-revalidate")
                setRequestProperty("Pragma", "no-cache")
            }
            if (conn.responseCode != 200) return null
            val body = conn.inputStream.bufferedReader().use { it.readText() }
            JSONObject(body).optJSONObject("fields")
        } catch (_: Exception) {
            null
        } finally {
            conn?.disconnect()
        }
    }

    /**
     * Authoritatively queries Firebase Firestore (/settings/publishedVersion) from native Android
     * Kotlin on launch and resume. Monotonically persists any newer required version to
     * SharedPreferences so closing, force-stopping, clearing WebView storage, or going offline
     * can NEVER unlock an outdated version.
     */
    fun checkFirestoreRequiredVersion(activity: MainActivity) {
        val context = activity.applicationContext
        checkExecutor.execute {
            try {
                val cfg = readFirebasePublicConfig(context) ?: return@execute
                val (projectId, databaseId, apiKey) = cfg

                val pubFields = fetchFirestoreDocFields(projectId, databaseId, apiKey, "settings/publishedVersion")
                if (pubFields != null) {
                    val pubName = pubFields.optJSONObject("versionName")?.optString("stringValue", "")?.trim() ?: ""
                    val pubBuild = pubFields.optJSONObject("buildId")?.optString("stringValue", "")?.trim() ?: ""
                    val pubBuiltAt = pubFields.optJSONObject("builtAt")?.optString("stringValue", "")?.trim() ?: ""
                    if ((pubName.isNotEmpty() && !pubName.equals("latest", ignoreCase = true)) || pubBuild.isNotEmpty()) {
                        saveRequiredVersion(context, pubName, 0L, pubBuild, pubBuiltAt)
                    }
                }

                val outdated = isOutdatedBySavedPrefs(context)
                val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                val reportedBuild = prefs.getString(KEY_LIVE_WEB_BUILD_ID, "")?.trim() ?: ""
                if (outdated) {
                    activity.setUpdateLock(true)
                    val payload = getRequiredVersionJson(context)
                    activity.emitNativeVersionLock(payload)
                } else if (pubFields != null && reportedBuild.isNotEmpty()) {
                    // Only clear once live Firestore confirms the WebView-reported build >= required
                    clearRequiredVersionIfInstalled(context)
                    activity.setUpdateLock(false)
                }
            } catch (_: Exception) {
                if (isOutdatedBySavedPrefs(context)) {
                    activity.setUpdateLock(true)
                }
            }
        }
    }

    fun clearRequiredVersionIfInstalled(context: Context): Boolean {
        if (isOutdatedBySavedPrefs(context)) {
            return false
        }
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit()
            .remove(KEY_REQ_VERSION_NAME)
            .remove(KEY_REQ_VERSION_CODE)
            .remove(KEY_REQ_BUILD_ID)
            .remove(KEY_REQ_BUILT_AT)
            .commit()
        return true
    }

    fun getAppInfoJson(context: Context): String {
        val v = getInstalledVersion(context)
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val reqName = prefs.getString(KEY_REQ_VERSION_NAME, "") ?: ""
        val reqCode = prefs.getLong(KEY_REQ_VERSION_CODE, 0L)
        return JSONObject().apply {
            put("isNative", true)
            put("packageName", v.packageName)
            put("versionCode", v.versionCode)
            put("versionName", v.versionName)
            put("canInstallPackages", v.canInstallPackages)
            put("hasCachedApk", getVerifiedCachedApk(context, v.versionCode) != null)
            put("requiredVersionName", reqName)
            put("requiredVersionCode", reqCode)
        }.toString()
    }

    private fun getUpdatesDir(context: Context): File {
        val dir = File(context.cacheDir, UPDATES_SUBDIR)
        if (!dir.exists()) {
            dir.mkdirs()
        }
        return dir
    }

    private fun resolveConfinedFile(updatesDir: File, fileName: String): File {
        val baseCanonical = updatesDir.canonicalPath + File.separator
        val candidate = File(updatesDir, fileName)
        if (!candidate.canonicalPath.startsWith(baseCanonical)) {
            throw SecurityException("Invalid update cache path")
        }
        return candidate
    }

    private fun readArchiveInfo(context: Context, apkFile: File): Pair<String, Long>? {
        return try {
            val pm = context.packageManager
            val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                pm.getPackageArchiveInfo(
                    apkFile.absolutePath,
                    android.content.pm.PackageManager.PackageInfoFlags.of(0)
                )
            } else {
                @Suppress("DEPRECATION")
                pm.getPackageArchiveInfo(apkFile.absolutePath, 0)
            } ?: return null
            val code = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                info.longVersionCode
            } else {
                @Suppress("DEPRECATION")
                info.versionCode.toLong()
            }
            Pair(info.packageName ?: "", code)
        } catch (_: Exception) {
            null
        }
    }

    private fun getVerifiedCachedApk(context: Context, minTargetVersionCode: Long): File? {
        return try {
            val dir = getUpdatesDir(context)
            val apk = resolveConfinedFile(dir, APK_FILENAME)
            if (!apk.exists() || apk.length() <= 0L) return null
            val installed = getInstalledVersion(context)
            val archive = readArchiveInfo(context, apk) ?: return null
            if (archive.first != context.packageName) return null
            if (archive.second <= installed.versionCode) return null
            if (minTargetVersionCode > 0L && archive.second < minTargetVersionCode) return null
            apk
        } catch (_: Exception) {
            null
        }
    }

    /** Deletes any previously downloaded APK once it matches or predates the installed version. */
    fun cleanupOldApks(context: Context) {
        executor.execute {
            try {
                val installed = getInstalledVersion(context)
                val dir = getUpdatesDir(context)
                val part = resolveConfinedFile(dir, PART_FILENAME)
                if (part.exists()) part.delete()

                val apk = resolveConfinedFile(dir, APK_FILENAME)
                if (apk.exists()) {
                    val archive = readArchiveInfo(context, apk)
                    if (archive == null ||
                        archive.first != context.packageName ||
                        archive.second <= installed.versionCode
                    ) {
                        apk.delete()
                        lastVerifiedVersionCode = 0L
                    } else {
                        lastVerifiedVersionCode = archive.second
                    }
                }
            } catch (_: Exception) {
            }
        }
    }

    fun isSafeHttpsUrl(rawUrl: String): Boolean {
        return try {
            val trimmed = rawUrl.trim()
            if (trimmed.isEmpty() || trimmed.length > 512 || trimmed.any { it.isWhitespace() }) {
                return false
            }
            val parsed = URL(trimmed)
            if (!parsed.protocol.equals("https", ignoreCase = true)) return false
            val host = parsed.host?.lowercase()?.trim() ?: return false
            if (host.isEmpty()) return false
            if (host == "localhost" || host.endsWith(".local") || host.endsWith(".localhost")) {
                return false
            }
            // Reject loopback, link-local, or private IP literals when given directly
            if (Regex("^\\d+\\.\\d+\\.\\d+\\.\\d+$").matches(host) || host.contains(':')) {
                val addr = InetAddress.getByName(host)
                if (addr.isAnyLocalAddress ||
                    addr.isLoopbackAddress ||
                    addr.isLinkLocalAddress ||
                    addr.isSiteLocalAddress
                ) {
                    return false
                }
            }
            true
        } catch (_: Exception) {
            false
        }
    }

    private fun openSafeHttpsConnection(initialUrl: String): HttpURLConnection {
        var currentUrl = initialUrl.trim()
        for (hop in 0..MAX_REDIRECTS) {
            if (!isSafeHttpsUrl(currentUrl)) {
                throw SecurityException("Only public HTTPS APK download URLs are allowed.")
            }
            val conn = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
                instanceFollowRedirects = false
                connectTimeout = CONNECT_TIMEOUT_MS
                readTimeout = READ_TIMEOUT_MS
                requestMethod = "GET"
                setRequestProperty("Accept", "application/vnd.android.package-archive,application/octet-stream,*/*")
                setRequestProperty("User-Agent", "KLUTime-Android-Updater")
                setRequestProperty("Cache-Control", "no-cache")
            }
            val code = conn.responseCode
            if (code in 300..399) {
                val location = conn.getHeaderField("Location")?.trim()
                conn.disconnect()
                if (location.isNullOrEmpty()) {
                    throw IllegalStateException("Redirect missing Location header.")
                }
                currentUrl = URL(URL(currentUrl), location).toString()
                continue
            }
            if (code !in 200..299) {
                conn.disconnect()
                throw IllegalStateException("Download failed (HTTP $code).")
            }
            return conn
        }
        throw IllegalStateException("Too many redirects while downloading update.")
    }

    fun startDownloadAndInstall(
        activity: MainActivity,
        rawUrl: String,
        targetVersionCode: Long,
        onEvent: (String) -> Unit
    ) {
        val context = activity.applicationContext
        val emit: (String, Int, Long, Long, String?) -> Unit = { status, progress, downloaded, total, message ->
            val payload = JSONObject().apply {
                put("status", status)
                put("progress", progress)
                put("downloadedBytes", downloaded)
                put("totalBytes", total)
                if (!message.isNullOrEmpty()) put("message", message)
            }.toString()
            onEvent(payload)
        }

        // Reuse an already-downloaded verified APK for this version (e.g. after granting install permission)
        val cached = getVerifiedCachedApk(context, targetVersionCode)
        if (cached != null) {
            launchInstallerOrRequestPermission(activity, cached, emit)
            return
        }

        if (!isSafeHttpsUrl(rawUrl)) {
            emit("error", 0, 0L, 0L, "Invalid update link. Must be a secure HTTPS URL.")
            return
        }

        if (!isDownloading.compareAndSet(false, true)) {
            emit("downloading", 0, 0L, 0L, "Download already in progress…")
            return
        }

        emit("downloading", 0, 0L, -1L, "Connecting to download server…")

        executor.execute {
            var conn: HttpURLConnection? = null
            var partFile: File? = null
            try {
                val dir = getUpdatesDir(context)
                partFile = resolveConfinedFile(dir, PART_FILENAME)
                val apkFile = resolveConfinedFile(dir, APK_FILENAME)
                if (partFile.exists()) partFile.delete()

                conn = openSafeHttpsConnection(rawUrl)
                val totalBytes = conn.contentLengthLong
                if (totalBytes > MAX_APK_BYTES) {
                    throw IllegalStateException("Update file exceeds the 250 MB safety limit.")
                }

                var downloadedBytes = 0L
                var lastPct = -1
                var lastEmitTime = 0L

                BufferedInputStream(conn.inputStream).use { input ->
                    FileOutputStream(partFile).use { output ->
                        val buffer = ByteArray(16 * 1024)
                        while (true) {
                            val read = input.read(buffer)
                            if (read == -1) break
                            downloadedBytes += read
                            if (downloadedBytes > MAX_APK_BYTES) {
                                throw IllegalStateException("Update file exceeds the 250 MB safety limit.")
                            }
                            output.write(buffer, 0, read)

                            val nowMs = System.currentTimeMillis()
                            val pct = if (totalBytes > 0L) {
                                ((downloadedBytes * 100L) / totalBytes).toInt().coerceIn(0, 100)
                            } else {
                                -1
                            }
                            if (pct != lastPct || nowMs - lastEmitTime >= 350L) {
                                lastPct = pct
                                lastEmitTime = nowMs
                                emit("downloading", pct, downloadedBytes, totalBytes, null)
                            }
                        }
                        output.flush()
                    }
                }

                if (downloadedBytes <= 0L) {
                    throw IllegalStateException("Downloaded update file is empty.")
                }

                if (apkFile.exists()) apkFile.delete()
                if (!partFile.renameTo(apkFile)) {
                    partFile.copyTo(apkFile, overwrite = true)
                    partFile.delete()
                }

                // Verify the downloaded file is a valid APK for this exact package name
                val installed = getInstalledVersion(context)
                val archive = readArchiveInfo(context, apkFile)
                if (archive == null) {
                    apkFile.delete()
                    throw IllegalStateException("Downloaded file is not a valid Android APK.")
                }
                if (archive.first != context.packageName) {
                    apkFile.delete()
                    throw SecurityException(
                        "Package mismatch: expected ${context.packageName} but downloaded ${archive.first}."
                    )
                }
                if (archive.second <= installed.versionCode) {
                    apkFile.delete()
                    throw IllegalStateException(
                        "The downloaded APK (v${archive.second}) is not newer than your installed version (v${installed.versionCode})."
                    )
                }

                lastVerifiedVersionCode = archive.second
                emit("verifying", 100, downloadedBytes, totalBytes, "Launching installer…")
                launchInstallerOrRequestPermission(activity, apkFile, emit)
            } catch (e: Exception) {
                try {
                    partFile?.delete()
                } catch (_: Exception) {
                }
                emit("error", 0, 0L, 0L, e.message ?: "Could not download the update.")
            } finally {
                conn?.disconnect()
                isDownloading.set(false)
            }
        }
    }

    private fun launchInstallerOrRequestPermission(
        activity: MainActivity,
        apkFile: File,
        emit: (String, Int, Long, Long, String?) -> Unit
    ) {
        val context = activity.applicationContext
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
            !context.packageManager.canRequestPackageInstalls()
        ) {
            emit(
                "permission_required",
                100,
                apkFile.length(),
                apkFile.length(),
                "Allow KLU Time to install unknown apps, then return and tap Install Update."
            )
            activity.runOnUiThread {
                try {
                    val intent = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES).apply {
                        data = Uri.parse("package:${activity.packageName}")
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    activity.startActivity(intent)
                } catch (_: Exception) {
                }
            }
            return
        }

        activity.runOnUiThread {
            try {
                val contentUri: Uri = FileProvider.getUriForFile(
                    context,
                    "${context.packageName}.fileprovider",
                    apkFile
                )
                val installIntent = Intent(Intent.ACTION_VIEW).apply {
                    setDataAndType(contentUri, "application/vnd.android.package-archive")
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                activity.startActivity(installIntent)
                emit(
                    "ready_to_install",
                    100,
                    apkFile.length(),
                    apkFile.length(),
                    "Confirm Install on Android's screen to update without losing your data."
                )
            } catch (e: Exception) {
                emit("error", 0, 0L, 0L, e.message ?: "Could not open Android's installer.")
            }
        }
    }

    fun openExternalUpdateUrl(activity: MainActivity, rawUrl: String) {
        val trimmed = rawUrl.trim()
        if (!isSafeHttpsUrl(trimmed)) return
        activity.runOnUiThread {
            try {
                val intent = Intent(Intent.ACTION_VIEW, Uri.parse(trimmed)).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                activity.startActivity(intent)
            } catch (_: Exception) {
            }
        }
    }

    fun openInstallUnknownAppsSettings(activity: MainActivity) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        activity.runOnUiThread {
            try {
                val intent = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES).apply {
                    data = Uri.parse("package:${activity.packageName}")
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                activity.startActivity(intent)
            } catch (_: Exception) {
            }
        }
    }
}
