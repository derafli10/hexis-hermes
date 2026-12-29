package com.hexis

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log

/**
 * Restores the timer and schedule alarms after a reboot, because Android drops
 * all alarms.
 *
 * Works from the SharedPreferences mirror without opening the app. JavaScript
 * replays missed transitions into MMKV and the outbox when the app is opened.
 *
 * Requirements: FR-5 (Timer Hardening), FR-14 (Late Start Recovery)
 */
class BootCompletedReceiver : BroadcastReceiver() {

    companion object {
        private const val TAG = "BootCompletedReceiver"
        private const val PREFS_NAME = "timer_state"
        private const val KEY_SESSION_ID = "session_id"
        private const val KEY_STATE = "state"
        private const val KEY_FOCUS_END_TIME_MS = "focus_end_time_ms"
        private const val KEY_BREAK_DURATION_MS = "break_duration_ms"
        private const val KEY_BREAK_START_TIME_MS = "break_start_time_ms"
        private const val KEY_BREAK_END_TIME_MS = "break_end_time_ms"
        private const val KEY_IDLE_START_TIME_MS = "idle_start_time_ms"
    }

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED) {
            Log.w(TAG, "Received non-boot intent: ${intent.action}")
            return
        }

        KeepAliveService.start(context)

        // The timer first, so a due block sees the session that is still running.
        restoreTimer(context)
        ScheduledFocusManager.restoreAfterBoot(context)
    }

    private fun restoreTimer(context: Context) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val sessionId = prefs.getString(KEY_SESSION_ID, null)

        if (sessionId.isNullOrBlank()) {
            Log.d(TAG, "No active session to restore")
            return
        }

        val plan = BootRestorePlanner.plan(
            TimerSnapshot(
                state = prefs.getString(KEY_STATE, null),
                focusEndMs = prefs.getLong(KEY_FOCUS_END_TIME_MS, 0L),
                breakDurationMs = prefs.getLong(KEY_BREAK_DURATION_MS, 0L),
                breakStartMs = prefs.getLong(KEY_BREAK_START_TIME_MS, 0L),
                breakEndMs = prefs.getLong(KEY_BREAK_END_TIME_MS, 0L)
            ),
            System.currentTimeMillis()
        )

        if (plan == null) {
            Log.d(TAG, "Session $sessionId has no running phase to restore")
            return
        }

        val saved = prefs.edit()
            .putString(KEY_STATE, plan.state)
            .putLong(KEY_BREAK_START_TIME_MS, plan.breakStartMs)
            .putLong(KEY_BREAK_END_TIME_MS, plan.breakEndMs)
            .putLong(KEY_IDLE_START_TIME_MS, plan.idleStartMs)
            .commit()

        if (!saved) {
            Log.e(TAG, "Failed to persist restored state for session=$sessionId")
        }

        val scheduled = plan.alarmPrefix?.let { prefix ->
            TimerAlarmScheduler.schedule(context, "$prefix$sessionId", plan.alarmAtMs)
        }

        Log.i(
            TAG,
            "Session restored: session=$sessionId, state=${plan.state}, " +
                "alarmScheduled=$scheduled"
        )
    }
}
