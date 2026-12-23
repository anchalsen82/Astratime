package com.astratime.app

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

data class ScheduledAlarm(
    val id: String,
    val dayIndex: Int, // 0 = Mon .. 5 = Sat, 6 = Sun
    val triggerMinute: Int,
    val title: String,
    val body: String,
    val isStartAlert: Boolean
)

data class StoredAlarmPayload(
    val enabled: Boolean,
    val soundEnabled: Boolean,
    val vibrationEnabled: Boolean,
    val alarmTone: String,
    val durationSeconds: Int,
    val alarms: List<ScheduledAlarm>
)

object AlarmStorage {
    private const val PREFS_NAME = "astratime_alarms_prefs"
    private const val KEY_PAYLOAD = "payload_json"
    private const val KEY_REQUEST_CODES = "registered_request_codes"

    fun savePayload(context: Context, rawJson: String): StoredAlarmPayload? {
        val parsed = parsePayload(rawJson) ?: return null
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_PAYLOAD, rawJson)
            .apply()
        return parsed
    }

    fun loadPayload(context: Context): StoredAlarmPayload? {
        val raw = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getString(KEY_PAYLOAD, null) ?: return null
        return parsePayload(raw)
    }

    fun saveRequestCodes(context: Context, codes: Set<Int>) {
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putStringSet(KEY_REQUEST_CODES, codes.map { it.toString() }.toSet())
            .apply()
    }

    fun loadRequestCodes(context: Context): Set<Int> {
        val stored = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getStringSet(KEY_REQUEST_CODES, emptySet()) ?: emptySet()
        return stored.mapNotNull { it.toIntOrNull() }.toSet()
    }

    fun parsePayload(rawJson: String): StoredAlarmPayload? {
        return try {
            val obj = JSONObject(rawJson)
            val arr = obj.optJSONArray("alarms") ?: JSONArray()
            val items = mutableListOf<ScheduledAlarm>()
            for (i in 0 until arr.length()) {
                val item = arr.optJSONObject(i) ?: continue
                val id = item.optString("id").trim()
                if (id.isEmpty()) continue
                items.add(
                    ScheduledAlarm(
                        id = id,
                        dayIndex = item.optInt("dayIndex", 0).coerceIn(0, 6),
                        triggerMinute = item.optInt("triggerMinute", 540),
                        title = item.optString("title", "Class reminder"),
                        body = item.optString("body", "Time for class"),
                        isStartAlert = item.optBoolean("isStartAlert", false)
                    )
                )
            }
            StoredAlarmPayload(
                enabled = obj.optBoolean("enabled", true),
                soundEnabled = obj.optBoolean("soundEnabled", true),
                vibrationEnabled = obj.optBoolean("vibrationEnabled", true),
                alarmTone = obj.optString("alarmTone", "loud"),
                durationSeconds = obj.optInt("durationSeconds", 60).coerceAtLeast(60),
                alarms = items
            )
        } catch (_: Exception) {
            null
        }
    }

    fun requestCodeForAlarm(id: String): Int {
        // Stable non-negative request code avoiding collisions across process restarts
        var hash = 17
        for (ch in id) {
            hash = hash * 31 + ch.code
        }
        return (hash and 0x7FFFFFFF).coerceAtLeast(1000)
    }
}
