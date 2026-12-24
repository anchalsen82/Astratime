package com.astratime.app

import android.Manifest
import android.app.AlarmManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import android.webkit.JavascriptInterface
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import org.json.JSONObject

class AstraTimeBridge(
    private val activity: MainActivity
) {

    @JavascriptInterface
    fun isNative(): Boolean = true

    @JavascriptInterface
    fun syncAlarms(jsonPayload: String) {
        val context = activity.applicationContext
        val payload = AlarmStorage.savePayload(context, jsonPayload) ?: return
        AlarmScheduler.syncAll(context, payload)
    }

    @JavascriptInterface
    fun stopActiveAlarm() {
        val stopIntent = Intent(activity.applicationContext, AlarmService::class.java).apply {
            action = AlarmService.ACTION_STOP
        }
        activity.applicationContext.startService(stopIntent)
    }

    @JavascriptInterface
    fun getAlarmStatus(): String {
        val context = activity.applicationContext
        val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val powerManager = context.getSystemService(Context.POWER_SERVICE) as PowerManager

        val exactAlarmAllowed = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            alarmManager.canScheduleExactAlarms()
        } else {
            true
        }

        val notificationsAllowed = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED &&
                NotificationManagerCompat.from(context).areNotificationsEnabled()
        } else {
            NotificationManagerCompat.from(context).areNotificationsEnabled()
        }

        val batteryOptimizationIgnored = powerManager.isIgnoringBatteryOptimizations(context.packageName)

        return JSONObject().apply {
            put("isNative", true)
            put("exactAlarmAllowed", exactAlarmAllowed)
            put("notificationsAllowed", notificationsAllowed)
            put("batteryOptimizationIgnored", batteryOptimizationIgnored)
        }.toString()
    }

    @JavascriptInterface
    fun requestExactAlarmPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            activity.runOnUiThread {
                try {
                    val intent = Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM).apply {
                        data = Uri.parse("package:${activity.packageName}")
                    }
                    activity.startActivity(intent)
                } catch (_: Exception) {
                }
            }
        }
    }

    @JavascriptInterface
    fun requestNotificationPermission() {
        activity.runOnUiThread {
            activity.requestPostNotificationsIfNeeded(forceSettingsFallback = true)
        }
    }

    @JavascriptInterface
    fun requestBatteryOptimizationExemption() {
        activity.runOnUiThread {
            try {
                val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                    data = Uri.parse("package:${activity.packageName}")
                }
                activity.startActivity(intent)
            } catch (_: Exception) {
                try {
                    activity.startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
                } catch (_: Exception) {
                }
            }
        }
    }

    @JavascriptInterface
    fun triggerTestAlarm(
        title: String,
        body: String,
        durationSeconds: Int,
        soundEnabled: Boolean,
        vibrationEnabled: Boolean,
        alarmTone: String
    ) {
        val serviceIntent = Intent(activity.applicationContext, AlarmService::class.java).apply {
            action = AlarmService.ACTION_START
            putExtra(AlarmService.EXTRA_TITLE, title)
            putExtra(AlarmService.EXTRA_BODY, body)
            putExtra(AlarmService.EXTRA_DURATION_SECONDS, durationSeconds.coerceAtLeast(60))
            putExtra(AlarmService.EXTRA_SOUND_ENABLED, soundEnabled)
            putExtra(AlarmService.EXTRA_VIBRATION_ENABLED, vibrationEnabled)
            putExtra(AlarmService.EXTRA_ALARM_TONE, alarmTone)
            putExtra(AlarmService.EXTRA_IS_TEST, true)
        }
        ContextCompat.startForegroundService(activity.applicationContext, serviceIntent)
    }

    @JavascriptInterface
    fun getAppInfo(): String {
        return AppUpdater.getAppInfoJson(activity.applicationContext)
    }

    @JavascriptInterface
    fun startAppUpdate(downloadUrl: String, targetVersionCode: Long) {
        AppUpdater.startDownloadAndInstall(
            activity = activity,
            rawUrl = downloadUrl,
            targetVersionCode = targetVersionCode,
            onEvent = { json -> activity.emitUpdateProgress(json) }
        )
    }

    @JavascriptInterface
    fun openExternalUrl(url: String) {
        AppUpdater.openExternalUpdateUrl(activity, url)
    }

    @JavascriptInterface
    fun requestInstallUnknownAppsPermission() {
        AppUpdater.openInstallUnknownAppsSettings(activity)
    }

    @JavascriptInterface
    fun setUpdateLock(locked: Boolean) {
        activity.setUpdateLock(locked)
    }

    @JavascriptInterface
    fun saveRequiredVersion(versionName: String, versionCode: Long) {
        AppUpdater.saveRequiredVersion(activity.applicationContext, versionName, versionCode)
    }

    @JavascriptInterface
    fun getRequiredVersion(): String {
        return AppUpdater.getRequiredVersionJson(activity.applicationContext)
    }

    @JavascriptInterface
    fun clearRequiredVersionIfInstalled(): Boolean {
        return AppUpdater.clearRequiredVersionIfInstalled(activity.applicationContext)
    }

    @JavascriptInterface
    fun reportRunningWebVersion(versionName: String, buildId: String) {
        AppUpdater.reportRunningWebVersion(activity.applicationContext, versionName, buildId)
    }

    @JavascriptInterface
    fun clearWebCache() {
        activity.clearWebViewCache()
    }
}
