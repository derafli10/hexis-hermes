package com.hexis

import android.content.Context
import android.util.Log
import java.util.UUID

/**
 * Starts focus from the schedule without the app being open.
 *
 * Every entry point (alarm, button, schedule change, reboot) takes the same
 * lock and checks the block again, so a block starts at most once and never
 * after it was cancelled or removed.
 */
object ScheduledFocusManager {
    private const val TAG = "ScheduledFocus"
    private const val ALARM_PROMPT = "sched_prompt_"
    private const val ALARM_AUTO = "sched_auto_"
    private const val TIMER_PREFS = "timer_state"

    fun isScheduleAlarm(alarmId: String): Boolean =
        alarmId.startsWith(ALARM_PROMPT) || alarmId.startsWith(ALARM_AUTO)

    @Synchronized
    fun onAlarm(context: Context, alarmId: String) {
        if (alarmId.startsWith(ALARM_PROMPT)) {
            prompt(context, alarmId.removePrefix(ALARM_PROMPT))
        } else {
            start(context, alarmId.removePrefix(ALARM_AUTO), "auto")
        }
    }

    @Synchronized
    fun onStartPressed(context: Context, key: String) = start(context, key, "prompt")

    @Synchronized
    fun onCancelPressed(context: Context, key: String) {
        Log.i(TAG, "Cancelled by user: $key")
        close(context, ScheduledFocusStore(context), listOf(key))
    }

    /** Replace the schedule with the one from the app. */
    @Synchronized
    fun sync(context: Context, blocks: List<ScheduledBlock>) {
        val store = ScheduledFocusStore(context)
        val previous = store.blocks.map { it.key }.toSet()
        val current = blocks.map { it.key }.toSet()

        (previous - current).forEach { cancelAlarms(context, it) }

        val prompting = store.promptingKey
        if (prompting != null && prompting !in current) {
            store.promptingKey = null
            ScheduledFocusNotifications.dismiss(context)
        }

        // The app also sends the schedule when a session ends, such as after Cancel.
        if (runningUntil(context) == null) {
            ScheduledFocusNotifications.dismissStartChime(context)
        }

        store.blocks = blocks
        apply(context, store, previous)
    }

    /** Android drops all alarms on reboot, including a running countdown. */
    @Synchronized
    fun restoreAfterBoot(context: Context) {
        val store = ScheduledFocusStore(context)
        store.promptingKey = null
        apply(context, store, store.blocks.map { it.key }.toSet())
    }

    /** The user started this block in the app. */
    @Synchronized
    fun markStarted(context: Context, blockId: String) {
        val store = ScheduledFocusStore(context)
        close(context, store, store.blocks.filter { it.blockId == blockId }.map { it.key })
    }

    @Synchronized
    fun nextBlock(context: Context, nowMs: Long): ScheduledBlock? {
        val store = ScheduledFocusStore(context)
        val handled = store.handledKeys
        return store.blocks
            .filter { it.startMs > nowMs && it.key !in handled }
            .minByOrNull { it.startMs }
    }

    @Synchronized
    fun sessionsJson(context: Context): String = ScheduledFocusStore(context).sessionsJson

    /** JavaScript has taken over these sessions and shows its own notification. */
    @Synchronized
    fun acknowledgeSessions(context: Context, ids: Set<String>) {
        val store = ScheduledFocusStore(context)
        store.removeSessions(ids)
        if (store.promptingKey == null) {
            ScheduledFocusNotifications.dismiss(context)
        }
    }

    private fun apply(context: Context, store: ScheduledFocusStore, knownKeys: Set<String>) {
        val now = System.currentTimeMillis()
        val plan = ScheduledFocusRules.planSync(
            store.blocks, knownKeys, store.handledKeys, store.promptingKey, now
        )

        store.markHandled(plan.skip.map { it.key }, now)
        plan.schedule.forEach {
            TimerAlarmScheduler.schedule(context, ALARM_PROMPT + it.key, it.startMs)
        }
        plan.promptNow.forEach { prompt(context, it.key) }

        Log.i(TAG, "Schedule applied: ${plan.schedule.size} upcoming, ${plan.promptNow.size} due")
    }

    private fun prompt(context: Context, key: String) {
        val store = ScheduledFocusStore(context)
        val block = openBlock(store, key) ?: return
        if (store.promptingKey == key) return

        val now = System.currentTimeMillis()

        when (val decision = ScheduledFocusRules.decide(block, now, runningUntil(context))) {
            is PromptDecision.Prompt -> {
                val autoStartMs = now + ScheduledFocusRules.COUNTDOWN_MS
                store.promptingKey = key
                ScheduledFocusNotifications.showPrompt(context, block, autoStartMs)
                TimerAlarmScheduler.schedule(context, ALARM_AUTO + key, autoStartMs)
            }
            is PromptDecision.Wait ->
                TimerAlarmScheduler.schedule(context, ALARM_PROMPT + key, decision.untilMs)
            is PromptDecision.Missed -> miss(context, store, block)
        }

        Log.i(TAG, "Block due: $key")
    }

    private fun start(context: Context, key: String, source: String) {
        val store = ScheduledFocusStore(context)
        val block = openBlock(store, key) ?: return
        val now = System.currentTimeMillis()

        // The user may have started something else during the countdown.
        val decision = ScheduledFocusRules.decide(block, now, runningUntil(context))
        if (decision is PromptDecision.Wait) {
            cancelAlarms(context, key)
            store.promptingKey = null
            ScheduledFocusNotifications.dismiss(context)
            TimerAlarmScheduler.schedule(context, ALARM_PROMPT + key, decision.untilMs)
            return
        }

        val focusMs = ScheduledFocusRules.focusMs(block, now)
        if (focusMs == null) {
            miss(context, store, block)
            return
        }

        val sessionId = UUID.randomUUID().toString()

        // Record the session first: without it the app would never learn about it.
        if (
            !store.addSession(NativeSessionRecord(sessionId, block, now, focusMs, source)) ||
            !writeTimerState(context, sessionId, block, now, focusMs)
        ) {
            Log.e(TAG, "Could not save the session for $key")
            store.removeSessions(setOf(sessionId))
            return
        }

        close(context, store, listOf(key))

        val focusEndMs = now + focusMs
        TimerAlarmScheduler.schedule(context, "focus_end_$sessionId", focusEndMs)
        ScheduledFocusNotifications.showStarted(context, block, focusEndMs, source == "auto")
        ScheduledFocusModule.notifySessionStarted()

        Log.i(TAG, "Session started: $sessionId, source=$source, block=$key")
    }

    private fun openBlock(store: ScheduledFocusStore, key: String): ScheduledBlock? {
        val block = store.blocks.find { it.key == key }
        if (block == null || key in store.handledKeys) {
            Log.i(TAG, "Ignoring block that is gone or already handled: $key")
            return null
        }
        return block
    }

    private fun miss(context: Context, store: ScheduledFocusStore, block: ScheduledBlock) {
        close(context, store, listOf(block.key))
        ScheduledFocusNotifications.showMissed(context, block)
        Log.i(TAG, "Block missed: ${block.key}")
    }

    /** Stop prompting for these blocks for good. */
    private fun close(context: Context, store: ScheduledFocusStore, keys: List<String>) {
        keys.forEach { cancelAlarms(context, it) }
        store.markHandled(keys, System.currentTimeMillis())

        if (store.promptingKey in keys) {
            store.promptingKey = null
            ScheduledFocusNotifications.dismiss(context)
        }
    }

    private fun cancelAlarms(context: Context, key: String) {
        TimerAlarmScheduler.cancel(context, ALARM_PROMPT + key)
        TimerAlarmScheduler.cancel(context, ALARM_AUTO + key)
    }

    /** End of the running session including its break, or null when none is known. */
    private fun runningUntil(context: Context): Long? {
        val prefs = context.getSharedPreferences(TIMER_PREFS, Context.MODE_PRIVATE)

        return when (prefs.getString("state", null)) {
            "RUNNING_FOCUS" ->
                prefs.getLong("focus_end_time_ms", 0L) + prefs.getLong("break_duration_ms", 0L)
            "RUNNING_BREAK" -> prefs.getLong("break_end_time_ms", 0L)
            else -> null
        }
    }

    /** Same keys as TimerStateModule. From here on AlarmReceiver handles the session. */
    private fun writeTimerState(
        context: Context,
        sessionId: String,
        block: ScheduledBlock,
        startMs: Long,
        focusMs: Long
    ): Boolean =
        context.getSharedPreferences(TIMER_PREFS, Context.MODE_PRIVATE).edit()
            .putString("session_id", sessionId)
            .putString("block_id", block.blockId)
            .putString("task_title", block.taskTitle)
            .putString("state", "RUNNING_FOCUS")
            .putLong("focus_duration_ms", focusMs)
            .putLong("break_duration_ms", block.breakMs)
            .putLong("start_time_ms", startMs)
            .putLong("focus_end_time_ms", startMs + focusMs)
            .putLong("break_start_time_ms", 0L)
            .putLong("break_end_time_ms", 0L)
            .putLong("idle_start_time_ms", 0L)
            .putString("logical_day", block.logicalDay)
            .putInt("slot_index", block.slotIndex)
            .commit()
}
