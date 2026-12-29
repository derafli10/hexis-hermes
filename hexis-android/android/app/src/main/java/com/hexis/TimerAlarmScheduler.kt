package com.hexis

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.util.Log

/**
 * Schedules timer alarms from native code, without React Native.
 *
 * The intent and request code must match AlarmManagerModule so that both
 * replace and cancel the same alarm.
 */
object TimerAlarmScheduler {
    private const val TAG = "TimerAlarmScheduler"

    fun schedule(
        context: Context,
        alarmId: String,
        triggerAtMs: Long
    ): Boolean {
        return try {
            val alarmManager = context.getSystemService(
                Context.ALARM_SERVICE
            ) as AlarmManager

            val pendingIntent = pendingIntent(context, alarmId, triggerAtMs)

            if (
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
                !alarmManager.canScheduleExactAlarms()
            ) {
                Log.w(
                    TAG,
                    "Exact alarm permission unavailable; " +
                        "using inexact idle-allowed alarm"
                )

                alarmManager.setAndAllowWhileIdle(
                    AlarmManager.RTC_WAKEUP,
                    triggerAtMs,
                    pendingIntent
                )
            } else {
                // An alarm clock is the type a system may not delay to save power.
                alarmManager.setAlarmClock(
                    AlarmManager.AlarmClockInfo(triggerAtMs, openAppIntent(context)),
                    pendingIntent
                )
            }

            Log.d(
                TAG,
                "Native alarm scheduled: id=$alarmId, " +
                    "triggerAt=$triggerAtMs"
            )

            true
        } catch (error: Exception) {
            Log.e(
                TAG,
                "Failed to schedule native alarm: ${error.message}",
                error
            )
            false
        }
    }

    /** Opened when the user taps the alarm in the system UI. */
    private fun openAppIntent(context: Context): PendingIntent =
        PendingIntent.getActivity(
            context,
            0,
            Intent(context, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

    fun cancel(context: Context, alarmId: String) {
        val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        alarmManager.cancel(pendingIntent(context, alarmId, 0L))
    }

    private fun pendingIntent(
        context: Context,
        alarmId: String,
        triggerAtMs: Long
    ): PendingIntent {
        val intent = Intent(context, AlarmReceiver::class.java).apply {
            action = AlarmReceiver.ACTION_TIMER_ALARM
            putExtra(AlarmReceiver.EXTRA_ALARM_ID, alarmId)
            putExtra(AlarmReceiver.EXTRA_TRIGGER_AT_MS, triggerAtMs)
        }

        return PendingIntent.getBroadcast(
            context,
            alarmId.hashCode(),
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }
}
