package com.astratime.app

import android.app.KeyguardManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Build
import android.os.Bundle
import android.view.WindowManager
import android.widget.Button
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat

class AlarmActivity : AppCompatActivity() {

    private lateinit var titleText: TextView
    private lateinit var bodyText: TextView
    private lateinit var countdownText: TextView

    private val stateReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.action != AlarmService.ACTION_ALARM_STATE) return
            val active = intent.getBooleanExtra(AlarmService.EXTRA_ACTIVE, false)
            val remaining = intent.getIntExtra(AlarmService.EXTRA_REMAINING_SECONDS, 0)
            if (!active) {
                finish()
                return
            }
            val mins = remaining / 60
            val secs = remaining % 60
            countdownText.text = String.format("Ringing & vibrating · %d:%02d left", mins, secs)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableShowOverLockScreen()
        setContentView(R.layout.activity_alarm)

        titleText = findViewById(R.id.alarmTitle)
        bodyText = findViewById(R.id.alarmBody)
        countdownText = findViewById(R.id.alarmCountdown)

        applyIntent(intent)

        findViewById<Button>(R.id.stopAlarmButton).setOnClickListener {
            val stopIntent = Intent(this, AlarmService::class.java).apply {
                action = AlarmService.ACTION_STOP
            }
            startService(stopIntent)
            finish()
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        applyIntent(intent)
    }

    override fun onStart() {
        super.onStart()
        ContextCompat.registerReceiver(
            this,
            stateReceiver,
            IntentFilter(AlarmService.ACTION_ALARM_STATE),
            ContextCompat.RECEIVER_NOT_EXPORTED
        )
    }

    override fun onStop() {
        try {
            unregisterReceiver(stateReceiver)
        } catch (_: Exception) {
        }
        super.onStop()
    }

    private fun applyIntent(intent: Intent) {
        titleText.text = intent.getStringExtra(AlarmService.EXTRA_TITLE) ?: "AstraTime Alarm"
        bodyText.text = intent.getStringExtra(AlarmService.EXTRA_BODY) ?: "Time for class"
        val duration = intent.getIntExtra(AlarmService.EXTRA_DURATION_SECONDS, 60).coerceAtLeast(60)
        countdownText.text = String.format("Ringing & vibrating · %d:%02d left", duration / 60, duration % 60)
    }

    private fun enableShowOverLockScreen() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true)
            setTurnScreenOn(true)
            val keyguardManager = getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager
            keyguardManager.requestDismissKeyguard(this, null)
        } else {
            @Suppress("DEPRECATION")
            window.addFlags(
                WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
                    WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON or
                    WindowManager.LayoutParams.FLAG_DISMISS_KEYGUARD
            )
        }
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }
}
