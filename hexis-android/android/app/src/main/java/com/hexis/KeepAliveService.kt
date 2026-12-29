package com.hexis

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.ServiceInfo
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.util.Log
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Keeps the Hexis process running, with a permanent silent notification.
 *
 * It does not keep Hexis running on XOS. Hexis is still frozen seconds after it
 * leaves the screen, and swiping it from the recent apps kills it without a
 * restart. The next alarm or opening the app brings the notification back.
 * Alarms are on time because of setAlarmClock, see TimerAlarmScheduler.
 */
class KeepAliveService : Service() {

    companion object {
        private const val TAG = "KeepAliveService"
        private const val CHANNEL_ID = "hexis_background_v1"
        private const val NOTIFICATION_ID = 7_001
        private const val PREFS_NAME = "background"
        private const val KEY_ENABLED = "enabled"

        /** While enabled, this is the only notification of a running session. */
        fun isEnabled(context: Context): Boolean =
            prefs(context).getBoolean(KEY_ENABLED, true)

        /** Start the service unless the user turned it off. Safe to call repeatedly. */
        fun start(context: Context) {
            if (!isEnabled(context)) return

            val intent = Intent(context, KeepAliveService::class.java)
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    context.startForegroundService(intent)
                } else {
                    context.startService(intent)
                }
            } catch (e: IllegalStateException) {
                // Android refuses this in some background states. The next alarm
                // or opening the app tries again.
                Log.w(TAG, "Not allowed to start now: ${e.message}")
            }
        }

        fun setEnabled(context: Context, enabled: Boolean) {
            prefs(context).edit().putBoolean(KEY_ENABLED, enabled).commit()
            if (enabled) {
                start(context)
            } else {
                context.stopService(Intent(context, KeepAliveService::class.java))
            }
        }

        private fun prefs(context: Context) =
            context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    }

    private val handler = Handler(Looper.getMainLooper())
    private val refresh = Runnable { notificationManager().notify(NOTIFICATION_ID, build()) }

    // Android keeps only a weak reference to this listener.
    private val onChange = SharedPreferences.OnSharedPreferenceChangeListener { _, _ ->
        // One save changes many keys. Update the notification once.
        handler.removeCallbacks(refresh)
        handler.postDelayed(refresh, 200)
    }

    private lateinit var watched: List<SharedPreferences>

    override fun onCreate() {
        super.onCreate()

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            notificationManager().createNotificationChannel(
                NotificationChannel(
                    CHANNEL_ID,
                    "Hexis aktif di background",
                    NotificationManager.IMPORTANCE_LOW
                ).apply {
                    description = "Menjaga alarm dan jadwal tetap tepat waktu"
                    setShowBadge(false)
                }
            )
        }

        watched = listOf("timer_state", "scheduled_focus").map {
            getSharedPreferences(it, Context.MODE_PRIVATE)
        }
        watched.forEach { it.registerOnSharedPreferenceChangeListener(onChange) }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(
                NOTIFICATION_ID,
                build(),
                ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
            )
        } else {
            startForeground(NOTIFICATION_ID, build())
        }
        return START_STICKY
    }

    override fun onDestroy() {
        watched.forEach { it.unregisterOnSharedPreferenceChangeListener(onChange) }
        handler.removeCallbacks(refresh)
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun build(): Notification {
        val timer = getSharedPreferences("timer_state", Context.MODE_PRIVATE)
        val now = System.currentTimeMillis()
        val format = SimpleDateFormat("HH:mm", Locale.ROOT)
        val status = BackgroundStatus.of(
            state = timer.getString("state", null),
            taskTitle = timer.getString("task_title", null).orEmpty(),
            focusEndMs = timer.getLong("focus_end_time_ms", 0L),
            breakEndMs = timer.getLong("break_end_time_ms", 0L),
            nextBlock = ScheduledFocusManager.nextBlock(this, now),
            nowMs = now,
            clock = { format.format(Date(it)) }
        )

        val openApp = PendingIntent.getActivity(
            this,
            NOTIFICATION_ID,
            Intent(this, MainActivity::class.java).apply {
                action = Intent.ACTION_MAIN
                addCategory(Intent.CATEGORY_LAUNCHER)
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
            },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        @Suppress("DEPRECATION")
        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, CHANNEL_ID)
        } else {
            Notification.Builder(this)
        }

        builder
            .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
            .setContentTitle(status.title)
            .setContentText(status.text)
            .setCategory(Notification.CATEGORY_SERVICE)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(status.countdownToMs != null)
            .setContentIntent(openApp)

        status.countdownToMs?.let {
            builder.setWhen(it).setUsesChronometer(true).setChronometerCountDown(true)
        }

        status.action?.let {
            builder.addAction(button(it, timer.getString("session_id", null).orEmpty()))
        }

        return builder.build()
    }

    /**
     * Opens the app, because JavaScript ends the session and writes its events.
     * MainActivity passes the link on, see handleTimerActionUrl.
     */
    @Suppress("DEPRECATION")
    private fun button(action: TimerAction, sessionId: String): Notification.Action {
        val link = Uri.Builder()
            .scheme("hexis")
            .authority("timer-action")
            .appendQueryParameter("action", action.id)
            .appendQueryParameter("sessionId", sessionId)
            .build()

        return Notification.Action.Builder(
            0,
            action.label,
            PendingIntent.getActivity(
                this,
                NOTIFICATION_ID,
                Intent(Intent.ACTION_VIEW, link, this, MainActivity::class.java).apply {
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
                },
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
        ).build()
    }

    private fun notificationManager() =
        getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
}
