
package com.hexis

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.net.Uri
import android.os.Build
import android.util.Log

class AlarmReceiver : BroadcastReceiver() {

    companion object {
        private const val TAG = "AlarmReceiver"

        const val ACTION_TIMER_ALARM = "com.hexis.TIMER_ALARM"
        const val EXTRA_ALARM_ID = "alarm_id"
        const val EXTRA_TRIGGER_AT_MS = "trigger_at_ms"

        private const val PREFS_NAME = "timer_state"

        private const val KEY_SESSION_ID = "session_id"
        private const val KEY_TASK_TITLE = "task_title"
        private const val KEY_STATE = "state"
        private const val KEY_BREAK_DURATION_MS = "break_duration_ms"
        private const val KEY_FOCUS_END_TIME_MS = "focus_end_time_ms"
        private const val KEY_BREAK_END_TIME_MS = "break_end_time_ms"
        private const val KEY_BREAK_START_TIME_MS = "break_start_time_ms"
        private const val KEY_IDLE_START_TIME_MS = "idle_start_time_ms"

        private const val KEY_FOCUS_ALARM_NOTIFIED_SESSION_ID =
            "focus_alarm_notified_session_id"

        private const val KEY_BREAK_ALARM_NOTIFIED_SESSION_ID =
            "break_alarm_notified_session_id"

        private const val CHANNEL_ID_ALARM = "hexis_timer_alarm"
    }

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != ACTION_TIMER_ALARM) {
            Log.w(TAG, "Unknown action: ${intent.action}")
            return
        }

        val alarmId = intent.getStringExtra(EXTRA_ALARM_ID)

        if (alarmId.isNullOrBlank()) {
            Log.e(TAG, "Alarm received without alarm_id")
            return
        }

        val isFocusAlarm = alarmId.startsWith("focus_end_")
        val isBreakAlarm = alarmId.startsWith("break_end_")

        if (!isFocusAlarm && !isBreakAlarm) {
            Log.w(TAG, "Unknown alarm ID: $alarmId")
            return
        }

        val sessionId = if (isFocusAlarm) {
            alarmId.removePrefix("focus_end_")
        } else {
            alarmId.removePrefix("break_end_")
        }

        val prefs = context.getSharedPreferences(
            PREFS_NAME,
            Context.MODE_PRIVATE
        )

        val currentSessionId = prefs.getString(KEY_SESSION_ID, null)
        val currentState = prefs.getString(KEY_STATE, null)

        // Prevent an old alarm from affecting a newer session.
        if (currentSessionId != sessionId) {
            Log.w(
                TAG,
                "Ignoring stale alarm: alarmSession=$sessionId, " +
                    "currentSession=$currentSessionId"
            )
            return
        }

        val now = System.currentTimeMillis()
        val suppliedTrigger = intent.getLongExtra(
            EXTRA_TRIGGER_AT_MS,
            0L
        )

        Log.d(
            TAG,
            "Alarm triggered: id=$alarmId, " +
                "state=$currentState, trigger=$suppliedTrigger"
        )

        if (isFocusAlarm) {
            handleFocusAlarm(
                context = context,
                prefs = prefs,
                sessionId = sessionId,
                alarmId = alarmId,
                currentState = currentState,
                triggerAtMs = suppliedTrigger,
                now = now
            )
        } else {
            handleBreakAlarm(
                context = context,
                prefs = prefs,
                sessionId = sessionId,
                alarmId = alarmId,
                currentState = currentState,
                triggerAtMs = suppliedTrigger,
                now = now
            )
        }
    }

    private fun handleFocusAlarm(
        context: Context,
        prefs: android.content.SharedPreferences,
        sessionId: String,
        alarmId: String,
        currentState: String?,
        triggerAtMs: Long,
        now: Long
    ) {
        // Prevent duplicate Focus chimes for the same session.
        if (
            prefs.getString(
                KEY_FOCUS_ALARM_NOTIFIED_SESSION_ID,
                null
            ) == sessionId
        ) {
            Log.d(
                TAG,
                "Focus alarm already notified for session=$sessionId"
            )
            return
        }

        val allowedStates = setOf(
            "RUNNING_FOCUS",
            "RUNNING_BREAK"
        )

        if (currentState == null || currentState !in allowedStates) {
            Log.w(
                TAG,
                "Ignoring Focus alarm for state=$currentState"
            )
            return
        }

        val savedFocusEnd = prefs.getLong(
            KEY_FOCUS_END_TIME_MS,
            0L
        )

        val effectiveFocusEnd = when {
            triggerAtMs > 0L -> triggerAtMs
            savedFocusEnd > 0L -> savedFocusEnd
            else -> now
        }

        val breakDuration = prefs.getLong(
            KEY_BREAK_DURATION_MS,
            0L
        )

        if (breakDuration <= 0L) {
            Log.e(
                TAG,
                "Invalid break duration for session=$sessionId"
            )
            return
        }

        val existingBreakStart = prefs.getLong(
            KEY_BREAK_START_TIME_MS,
            0L
        )

        val existingBreakEnd = prefs.getLong(
            KEY_BREAK_END_TIME_MS,
            0L
        )

        val breakStart = if (existingBreakStart > 0L) {
            existingBreakStart
        } else {
            effectiveFocusEnd
        }

        val breakEnd = if (existingBreakEnd > 0L) {
            existingBreakEnd
        } else {
            breakStart + breakDuration
        }

        /*
         * Preserve the existing Break deadline if JavaScript has
         * already transitioned the session.
         *
         * Otherwise, perform the native Focus -> Break transition.
         */
        val stateEditor = prefs.edit()

        if (currentState == "RUNNING_FOCUS") {
            stateEditor.putString(
                KEY_STATE,
                "RUNNING_BREAK"
            )
        }

        stateEditor
            .putLong(KEY_BREAK_START_TIME_MS, breakStart)
            .putLong(KEY_BREAK_END_TIME_MS, breakEnd)

        if (!stateEditor.commit()) {
            Log.e(
                TAG,
                "Failed to persist Break state for session=$sessionId"
            )
            return
        }

        // Schedule the next alarm from native code.
        // This does not depend on MainActivity or React Native.
        val breakAlarmScheduled = scheduleNativeAlarm(
            context = context,
            alarmId = "break_end_$sessionId",
            triggerAtMs = breakEnd
        )

        if (!breakAlarmScheduled) {
            Log.e(
                TAG,
                "Failed to schedule Break alarm for session=$sessionId"
            )
        }

        /*
         * Persist the notification marker.
         * This prevents the same Focus alarm from producing
         * another notification if the receiver is invoked again.
         */
        val markerSaved = prefs.edit()
            .putString(
                KEY_FOCUS_ALARM_NOTIFIED_SESSION_ID,
                sessionId
            )
            .commit()

        if (!markerSaved) {
            Log.e(
                TAG,
                "Failed to persist Focus notification marker"
            )
            return
        }

        val taskTitle = prefs.getString(
            KEY_TASK_TITLE,
            ""
        ).orEmpty()

        val notificationBody = if (taskTitle.isNotBlank()) {
            "Great work on \"$taskTitle\". Time for a break."
        } else {
            "Great work. Time for a break."
        }

        showAlarmNotification(
            context = context,
            sessionId = sessionId,
            alarmId = alarmId,
            triggerAtMs = effectiveFocusEnd,
            title = "Focus Complete!",
            body = notificationBody
        )

        Log.d(
            TAG,
            "Focus alarm handled: session=$sessionId, " +
                "breakEnd=$breakEnd, " +
                "breakAlarmScheduled=$breakAlarmScheduled"
        )
    }

    private fun handleBreakAlarm(
        context: Context,
        prefs: android.content.SharedPreferences,
        sessionId: String,
        alarmId: String,
        currentState: String?,
        triggerAtMs: Long,
        now: Long
    ) {
        // Prevent duplicate Break chimes for the same session.
        if (
            prefs.getString(
                KEY_BREAK_ALARM_NOTIFIED_SESSION_ID,
                null
            ) == sessionId
        ) {
            Log.d(
                TAG,
                "Break alarm already notified for session=$sessionId"
            )
            return
        }

        val allowedStates = setOf(
            "RUNNING_BREAK",
            "IDLE"
        )

        if (currentState == null || currentState !in allowedStates) {
            Log.w(
                TAG,
                "Ignoring Break alarm for state=$currentState"
            )
            return
        }

        val savedBreakEnd = prefs.getLong(
            KEY_BREAK_END_TIME_MS,
            0L
        )

        val effectiveBreakEnd = when {
            savedBreakEnd > 0L -> savedBreakEnd
            triggerAtMs > 0L -> triggerAtMs
            else -> now
        }

        val existingIdleStart = prefs.getLong(
            KEY_IDLE_START_TIME_MS,
            0L
        )

        val idleStart = if (existingIdleStart > 0L) {
            existingIdleStart
        } else {
            effectiveBreakEnd
        }

        /*
         * If JavaScript already transitioned the session to IDLE,
         * preserve that state and its existing idle timestamp.
         */
        val stateEditor = prefs.edit()

        if (currentState == "RUNNING_BREAK") {
            stateEditor.putString(
                KEY_STATE,
                "IDLE"
            )
        }

        stateEditor
            .putLong(KEY_IDLE_START_TIME_MS, idleStart)
            .putString(
                KEY_BREAK_ALARM_NOTIFIED_SESSION_ID,
                sessionId
            )

        if (!stateEditor.commit()) {
            Log.e(
                TAG,
                "Failed to persist Break completion for session=$sessionId"
            )
            return
        }

        val taskTitle = prefs.getString(
            KEY_TASK_TITLE,
            ""
        ).orEmpty()

        val notificationBody = if (taskTitle.isNotBlank()) {
            "Great work on \"$taskTitle\". Your Break has finished."
        } else {
            "Great work. Your Break period has finished."
        }

        showAlarmNotification(
            context = context,
            sessionId = sessionId,
            alarmId = alarmId,
            triggerAtMs = effectiveBreakEnd,
            title = "Session Complete!",
            body = notificationBody
        )

        Log.d(
            TAG,
            "Break alarm handled: session=$sessionId"
        )
    }

    private fun scheduleNativeAlarm(
        context: Context,
        alarmId: String,
        triggerAtMs: Long
    ): Boolean {
        return try {
            val alarmManager = context.getSystemService(
                Context.ALARM_SERVICE
            ) as AlarmManager

            val intent = Intent(
                context,
                AlarmReceiver::class.java
            ).apply {
                action = ACTION_TIMER_ALARM
                putExtra(EXTRA_ALARM_ID, alarmId)
                putExtra(EXTRA_TRIGGER_AT_MS, triggerAtMs)
            }

            val pendingIntent = PendingIntent.getBroadcast(
                context,
                alarmId.hashCode(),
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or
                    PendingIntent.FLAG_IMMUTABLE
            )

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
                alarmManager.setExactAndAllowWhileIdle(
                    AlarmManager.RTC_WAKEUP,
                    triggerAtMs,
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

    private fun showAlarmNotification(
        context: Context,
        sessionId: String,
        alarmId: String,
        triggerAtMs: Long,
        title: String,
        body: String
    ) {
        val notificationManager = context.getSystemService(
            Context.NOTIFICATION_SERVICE
        ) as NotificationManager

        ensureAlarmChannel(
            context,
            notificationManager
        )

        val launchIntent = Intent(
            context,
            MainActivity::class.java
        ).apply {
            action = MainActivity.ACTION_TIMER_ALARM_TRIGGERED

            putExtra(
                EXTRA_ALARM_ID,
                alarmId
            )

            putExtra(
                EXTRA_TRIGGER_AT_MS,
                triggerAtMs
            )

            flags = Intent.FLAG_ACTIVITY_CLEAR_TOP or
                Intent.FLAG_ACTIVITY_SINGLE_TOP

            data = Uri.parse(
                "hexis://timer-alarm?alarmId=" +
                    "${Uri.encode(alarmId)}&triggerAtMs=$triggerAtMs"
            )
        }

        val pendingIntentFlags =
            PendingIntent.FLAG_UPDATE_CURRENT or
                PendingIntent.FLAG_IMMUTABLE

        val contentIntent = PendingIntent.getActivity(
            context,
            alarmId.hashCode(),
            launchIntent,
            pendingIntentFlags
        )

        val builder = if (
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
        ) {
            Notification.Builder(
                context,
                CHANNEL_ID_ALARM
            )
        } else {
            Notification.Builder(context)
                .setSound(
                    Uri.parse(
                        "android.resource://${context.packageName}/" +
                            "${R.raw.alarm_chime}"
                    ),
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ALARM)
                        .setContentType(
                            AudioAttributes.CONTENT_TYPE_SONIFICATION
                        )
                        .build()
                )
                .setPriority(Notification.PRIORITY_MAX)
        }

        val notification = builder
            .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
            .setContentTitle(title)
            .setContentText(body)
            .setCategory(Notification.CATEGORY_ALARM)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setWhen(triggerAtMs)
            .setShowWhen(true)
            .setAutoCancel(true)
            .setOnlyAlertOnce(true)
            .setOngoing(false)
            .setContentIntent(contentIntent)
            .setVibrate(
                longArrayOf(0L, 500L, 250L, 500L)
            )
            .setColor(0xFF4169E1.toInt())
            .build()

        // Stable tag and notification ID prevent duplicate notification entries.
        notificationManager.notify(
            "hexis_$sessionId",
            alarmId.hashCode(),
            notification
        )

        Log.d(
            TAG,
            "Alarm notification displayed: $alarmId"
        )
    }

    private fun ensureAlarmChannel(
        context: Context,
        notificationManager: NotificationManager
    ) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return
        }

        // Do not recreate or overwrite an existing user-configured channel.
        if (
            notificationManager.getNotificationChannel(
                CHANNEL_ID_ALARM
            ) != null
        ) {
            return
        }

        val soundUri = Uri.parse(
            "android.resource://${context.packageName}/" +
                "${R.raw.alarm_chime}"
        )

        val audioAttributes = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ALARM)
            .setContentType(
                AudioAttributes.CONTENT_TYPE_SONIFICATION
            )
            .build()

        val channel = NotificationChannel(
            CHANNEL_ID_ALARM,
            "Timer Alarms",
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "Sound alerts when timer phases complete"
            enableVibration(true)
            vibrationPattern = longArrayOf(
                0L,
                500L,
                250L,
                500L
            )
            lockscreenVisibility = Notification.VISIBILITY_PUBLIC
            setSound(
                soundUri,
                audioAttributes
            )
        }

        notificationManager.createNotificationChannel(channel)
    }
}
