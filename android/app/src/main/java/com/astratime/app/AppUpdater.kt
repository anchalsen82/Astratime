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
    private const val MAX_REDIRECTS = 5
    private const val CONNECT_TIMEOUT_MS = 20_000
    private const val READ_TIMEOUT_MS = 30_000
    private const val MAX_APK_BYTES = 250L * 1024L * 1024L // 250 MB safety cap

    private val executor = Executors.newSingleThreadExecutor()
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

    fun getAppInfoJson(context: Context): String {
        val v = getInstalledVersion(context)
        return JSONObject().apply {
            put("isNative", true)
            put("packageName", v.packageName)
            put("versionCode", v.versionCode)
            put("versionName", v.versionName)
            put("canInstallPackages", v.canInstallPackages)
            put("hasCachedApk", getVerifiedCachedApk(context, v.versionCode) != null)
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
