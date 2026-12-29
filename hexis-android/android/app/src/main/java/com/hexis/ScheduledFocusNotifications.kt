package com.hexis

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Notifications for starting focus from the schedule. Each state replaces the
 * last, except the chime, which has its own notification.
 */
object ScheduledFocusNotifications {
    private const val TAG = "hexis_scheduled_focus"
    private const val ID = 1
    private const val CHIME_ID = 2

    /** Silent. For information that needs no attention. */
    private const val INFO_CHANNEL_ID = "hexis_schedule_info_v1"

    /** Removing a notification stops its sound, and the chime lasts 19 seconds. */
    private const val CHIME_VISIBLE_MS = 25_000L

    fun showPrompt(context: Context, block: ScheduledBlock, autoStartMs: Long) {
        show(
            context,
            builder(context, TimerAlarmChannel.ID)
                .setContentTitle("Waktunya fokus: ${block.taskTitle}")
                .setContentText("Mulai otomatis pukul ${clock(autoStartMs)}")
                .setCategory(Notification.CATEGORY_ALARM)
                .setOngoing(true)
                .addAction(action(context, block, ScheduledFocusReceiver.ACTION_START, "Jalankan"))
                .addAction(action(context, block, ScheduledFocusReceiver.ACTION_CANCEL, "Batalkan"))
        )
    }

    fun showStarted(
        context: Context,
        block: ScheduledBlock,
        focusEndMs: Long,
        withChime: Boolean
    ) {
        if (withChime) {
            showStartChime(context, block, focusEndMs)
        }

        // KeepAliveService already shows the session.
        if (KeepAliveService.isEnabled(context)) {
            dismiss(context)
            return
        }

        show(
            context,
            started(context, INFO_CHANNEL_ID, block, focusEndMs)
                .setCategory(Notification.CATEGORY_PROGRESS)
                .setOngoing(true)
        )
    }

    /**
     * Separate, because JavaScript takes over the session at once and then
     * removes the other notification, before Android has played the sound.
     */
    private fun showStartChime(context: Context, block: ScheduledBlock, focusEndMs: Long) {
        val builder = started(context, TimerAlarmChannel.ID, block, focusEndMs)
            // Do Not Disturb only lets a chime through in the alarm category.
            .setCategory(Notification.CATEGORY_ALARM)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            builder.setTimeoutAfter(CHIME_VISIBLE_MS)
        }
        show(context, builder, CHIME_ID)
    }

    private fun started(context: Context, channelId: String, block: ScheduledBlock, focusEndMs: Long) =
        builder(context, channelId)
            .setContentTitle("Fokus dimulai: ${block.taskTitle}")
            .setContentText("Berjalan sampai ${clock(focusEndMs)}")
            .setWhen(focusEndMs)
            .setUsesChronometer(true)
            .setChronometerCountDown(true)

    fun showMissed(context: Context, block: ScheduledBlock) {
        show(
            context,
            builder(context, INFO_CHANNEL_ID)
                .setContentTitle("Terlewat: ${block.taskTitle}")
                .setContentText("Sisa waktu blok ${clock(block.startMs)} terlalu sedikit untuk fokus.")
                .setAutoCancel(true)
        )
    }

    fun dismiss(context: Context) {
        manager(context).cancel(TAG, ID)
    }

    /** Also stops the sound. */
    fun dismissStartChime(context: Context) {
        manager(context).cancel(TAG, CHIME_ID)
    }

    private fun show(context: Context, builder: Notification.Builder, id: Int = ID) {
        TimerAlarmChannel.ensure(context)
        ensureInfoChannel(context)

        // Android stays silent when it only updates a visible notification.
        manager(context).cancel(TAG, id)
        manager(context).notify(TAG, id, builder.build())
    }

    @Suppress("DEPRECATION")
    private fun builder(context: Context, channelId: String): Notification.Builder {
        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(context, channelId)
        } else {
            Notification.Builder(context)
        }

        // The app opens only when the user taps the notification.
        val openApp = PendingIntent.getActivity(
            context,
            TAG.hashCode(),
            Intent(context, MainActivity::class.java).apply {
                action = Intent.ACTION_MAIN
                addCategory(Intent.CATEGORY_LAUNCHER)
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
            },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        return builder
            .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setShowWhen(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(openApp)
            .setColor(0xFFD95D2B.toInt())
    }

    @Suppress("DEPRECATION")
    private fun action(
        context: Context,
        block: ScheduledBlock,
        intentAction: String,
        label: String
    ): Notification.Action {
        val intent = Intent(context, ScheduledFocusReceiver::class.java).apply {
            action = intentAction
            putExtra(ScheduledFocusReceiver.EXTRA_KEY, block.key)
        }

        return Notification.Action.Builder(
            0,
            label,
            PendingIntent.getBroadcast(
                context,
                "$intentAction${block.key}".hashCode(),
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
        ).build()
    }

    private fun ensureInfoChannel(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return

        manager(context).createNotificationChannel(
            NotificationChannel(
                INFO_CHANNEL_ID,
                "Info Jadwal",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Fokus yang dimulai dari jadwal atau terlewat"
                lockscreenVisibility = Notification.VISIBILITY_PUBLIC
            }
        )
    }

    private fun manager(context: Context) =
        context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

    private fun clock(timeMs: Long): String =
        SimpleDateFormat("HH:mm", Locale.ROOT).format(Date(timeMs))
}
