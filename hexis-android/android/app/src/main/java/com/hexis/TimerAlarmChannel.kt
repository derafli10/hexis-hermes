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
    const val ID = "hexis_timer_chime_v2"

    // Never reuse these IDs: Android restores the old settings of a deleted channel.
    private val LEGACY_IDS = listOf(
        "hexis_timer_alarm",
        "hexis_timer_alarm_v2",
        "hexis_timer_status_silent_v1",
        "hexis_timer_chime_v1"
    )

    fun ensure(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return
        }

        val manager = context.getSystemService(
            Context.NOTIFICATION_SERVICE
        ) as NotificationManager

        LEGACY_IDS.forEach(manager::deleteNotificationChannel)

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
            // Refer to the sound by name. Numeric resource IDs can change between
            // builds, while the channel keeps the URI it was created with.
            setSound(
                Uri.parse(
                    "android.resource://${context.packageName}/raw/alarm_chime"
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
