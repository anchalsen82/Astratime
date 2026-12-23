package com.astratime.app

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import java.util.Calendar

object AlarmScheduler {

    fun syncAll(context: Context, payload: StoredAlarmPayload) {
        cancelAll(context)
        if (!payload.enabled) {
            AlarmStorage.saveRequestCodes(context, emptySet())
            return
        }

        val registered = mutableSetOf<Int>()
        for (alarm in payload.alarms) {
            val reqCode = scheduleSingle(
                context = context,
                alarm = alarm,
                durationSeconds = payload.durationSeconds,
                soundEnabled = payload.soundEnabled,
                vibrationEnabled = payload.vibrationEnabled,
                alarmTone = payload.alarmTone
            )
            registered.add(reqCode)
        }
        AlarmStorage.saveRequestCodes(context, registered)
    }

    fun rescheduleAllFromStorage(context: Context) {
        val payload = AlarmStorage.loadPayload(context) ?: return
        syncAll(context, payload)
    }

    fun rescheduleSingleFromStorage(context: Context, alarmId: String) {
        val payload = AlarmStorage.loadPayload(context) ?: return
        if (!payload.enabled) return
        val alarm = payload.alarms.firstOrNull { it.id == alarmId } ?: return
        scheduleSingle(
            context = context,
            alarm = alarm,
            durationSeconds = payload.durationSeconds,
            soundEnabled = payload.soundEnabled,
            vibrationEnabled = payload.vibrationEnabled,
            alarmTone = payload.alarmTone
        )
    }

    fun cancelAll(context: Context) {
        val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val codes = AlarmStorage.loadRequestCodes(context)
        for (code in codes) {
            val intent = Intent(context, AlarmReceiver::class.java)
            val pi = PendingIntent.getBroadcast(
                context,
                code,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            alarmManager.cancel(pi)
            pi.cancel()
        }
        AlarmStorage.saveRequestCodes(context, emptySet())
    }

    private fun scheduleSingle(
        context: Context,
        alarm: ScheduledAlarm,
        durationSeconds: Int,
        soundEnabled: Boolean,
        vibrationEnabled: Boolean,
        alarmTone: String
    ): Int {
        val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val requestCode = AlarmStorage.requestCodeForAlarm(alarm.id)
        val triggerAtMillis = computeNextWeeklyTriggerMillis(alarm.dayIndex, alarm.triggerMinute)

        val broadcastIntent = Intent(context, AlarmReceiver::class.java).apply {
            action = AlarmReceiver.ACTION_FIRE_ALARM
            putExtra(AlarmService.EXTRA_ALARM_ID, alarm.id)
            putExtra(AlarmService.EXTRA_TITLE, alarm.title)
            putExtra(AlarmService.EXTRA_BODY, alarm.body)
            putExtra(AlarmService.EXTRA_DURATION_SECONDS, durationSeconds.coerceAtLeast(60))
            putExtra(AlarmService.EXTRA_SOUND_ENABLED, soundEnabled)
            putExtra(AlarmService.EXTRA_VIBRATION_ENABLED, vibrationEnabled)
            putExtra(AlarmService.EXTRA_ALARM_TONE, alarmTone)
            putExtra(AlarmService.EXTRA_IS_TEST, false)
        }

        val pendingIntent = PendingIntent.getBroadcast(
            context,
            requestCode,
            broadcastIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val showAppIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val showPendingIntent = PendingIntent.getActivity(
            context,
            requestCode,
            showAppIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val canUseExact = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            alarmManager.canScheduleExactAlarms()
        } else {
            true
        }

        if (canUseExact) {
            try {
                // setAlarmClock wakes the device from Doze and guarantees exact alarm firing
                val info = AlarmManager.AlarmClockInfo(triggerAtMillis, showPendingIntent)
                alarmManager.setAlarmClock(info, pendingIntent)
                return requestCode
            } catch (_: SecurityException) {
                // Fallback below if exact alarm permission was revoked mid-call
            }
        }

        alarmManager.setAndAllowWhileIdle(
            AlarmManager.RTC_WAKEUP,
            triggerAtMillis,
            pendingIntent
        )
        return requestCode
    }

    /**
     * Converts (dayIndex: 0=Mon..6=Sun, triggerMinute: minutes since midnight, may be negative)
     * into the next future UTC epoch millisecond in the device's local timezone.
     */
    fun computeNextWeeklyTriggerMillis(dayIndex: Int, triggerMinute: Int): Long {
        val now = Calendar.getInstance()
        val target = Calendar.getInstance()

        // Normalize negative minutes (e.g., 00:05 minus 15 min => previous day 23:50)
        val dayShift = Math.floorDiv(triggerMinute, 1440)
        val normalizedMinute = Math.floorMod(triggerMinute, 1440)
        val hour = normalizedMinute / 60
        val minute = normalizedMinute % 60

        // Map Mon=0..Sat=5..Sun=6 -> Calendar.MONDAY(2)..Calendar.SATURDAY(7)..Calendar.SUNDAY(1)
        val baseCalendarDay = dayIndex + Calendar.MONDAY
        val adjustedCalendarDay = ((baseCalendarDay - Calendar.SUNDAY + dayShift) % 7 + 7) % 7 + Calendar.SUNDAY

        target.set(Calendar.DAY_OF_WEEK, adjustedCalendarDay)
        target.set(Calendar.HOUR_OF_DAY, hour)
        target.set(Calendar.MINUTE, minute)
        target.set(Calendar.SECOND, 0)
        target.set(Calendar.MILLISECOND, 0)

        // Advance to next week if this occurrence is already in the past (or within 2s of now)
        if (target.timeInMillis <= now.timeInMillis + 2_000L) {
            target.add(Calendar.WEEK_OF_YEAR, 1)
        }

        return target.timeInMillis
    }
}
