package com.hexis

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.media.AudioAttributes
import android.net.Uri
import android.os.Build

/**
 * Notification channel that plays the timer chime.
 *
 * It must be created here, not through Notifee: Notifee always uses
 * USAGE_NOTIFICATION, which follows the notification volume and is muted in
 * silent mode. Android locks a channel's sound once it exists, so changing the
 * sound or audio usage requires a new ID, also in NotificationService.ts.
 */
object TimerAlarmChannel {
    const val ID = "hexis_timer_alarm_v2"

    private const val LEGACY_ID = "hexis_timer_alarm"

    fun ensure(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return
        }

        val manager = context.getSystemService(
            Context.NOTIFICATION_SERVICE
        ) as NotificationManager

        manager.deleteNotificationChannel(LEGACY_ID)

        // Do not overwrite an existing user-configured channel.
        if (manager.getNotificationChannel(ID) != null) {
            return
        }

        val channel = NotificationChannel(
            ID,
            "Timer Alarms",
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "Sound alerts when timer phases complete"
            enableVibration(true)
            vibrationPattern = longArrayOf(0L, 500L, 250L, 500L)
            lockscreenVisibility = Notification.VISIBILITY_PUBLIC
            // Only takes effect if the user granted Do Not Disturb access.
            setBypassDnd(true)
            setSound(
                Uri.parse(
                    "android.resource://${context.packageName}/${R.raw.alarm_chime}"
                ),
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build()
            )
        }

        manager.createNotificationChannel(channel)
    }
}
