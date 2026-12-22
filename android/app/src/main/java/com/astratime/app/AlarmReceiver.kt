package com.astratime.app

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.content.ContextCompat

class AlarmReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != ACTION_FIRE_ALARM) return

        val alarmId = intent.getStringExtra(AlarmService.EXTRA_ALARM_ID) ?: ""
        val isTest = intent.getBooleanExtra(AlarmService.EXTRA_IS_TEST, false)

        val serviceIntent = Intent(context, AlarmService::class.java).apply {
            action = AlarmService.ACTION_START
            putExtra(AlarmService.EXTRA_ALARM_ID, alarmId)
            putExtra(AlarmService.EXTRA_TITLE, intent.getStringExtra(AlarmService.EXTRA_TITLE) ?: "AstraTime Alarm")
            putExtra(AlarmService.EXTRA_BODY, intent.getStringExtra(AlarmService.EXTRA_BODY) ?: "Time for class")
            putExtra(
                AlarmService.EXTRA_DURATION_SECONDS,
                intent.getIntExtra(AlarmService.EXTRA_DURATION_SECONDS, 60).coerceAtLeast(60)
            )
            putExtra(
                AlarmService.EXTRA_SOUND_ENABLED,
                intent.getBooleanExtra(AlarmService.EXTRA_SOUND_ENABLED, true)
            )
            putExtra(
                AlarmService.EXTRA_VIBRATION_ENABLED,
                intent.getBooleanExtra(AlarmService.EXTRA_VIBRATION_ENABLED, true)
            )
            putExtra(
                AlarmService.EXTRA_ALARM_TONE,
                intent.getStringExtra(AlarmService.EXTRA_ALARM_TONE) ?: "loud"
            )
        }

        ContextCompat.startForegroundService(context, serviceIntent)

        // Immediately schedule next week's occurrence so alarms keep repeating even if app stays closed
        if (!isTest && alarmId.isNotEmpty()) {
            AlarmScheduler.rescheduleSingleFromStorage(context, alarmId)
        }
    }

    companion object {
        const val ACTION_FIRE_ALARM = "com.astratime.app.ACTION_FIRE_ALARM"
    }
}
