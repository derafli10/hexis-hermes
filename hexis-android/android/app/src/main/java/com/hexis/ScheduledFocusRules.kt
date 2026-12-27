package com.hexis

/** A planned focus block, with the durations it has when it starts on time. */
data class ScheduledBlock(
    val blockId: String,
    val taskTitle: String,
    val blockType: String,
    val logicalDay: String,
    val slotIndex: Int,
    val startMs: Long,
    val endMs: Long,
    val focusMs: Long,
    val breakMs: Long
) {
    /** A block that moves to another time gets a new key, so it can prompt again. */
    val key: String get() = "$blockId@$startMs"
}

sealed class PromptDecision {
    object Prompt : PromptDecision()
    data class Wait(val untilMs: Long) : PromptDecision()
    object Missed : PromptDecision()
}

data class ScheduleSyncPlan(
    val schedule: List<ScheduledBlock>,
    val promptNow: List<ScheduledBlock>,
    val skip: List<ScheduledBlock>
)

/** Rules for starting focus from the schedule. No Android dependencies. */
object ScheduledFocusRules {
    const val COUNTDOWN_MS = 60_000L
    const val MIN_FOCUS_MS = 5 * 60_000L

    /**
     * Focus duration when starting at [startAtMs], or null when too little is left.
     *
     * The block end is fixed and the break is never shortened, so starting late
     * only costs focus time.
     */
    fun focusMs(block: ScheduledBlock, startAtMs: Long): Long? {
        val available = block.endMs - block.breakMs - startAtMs
        val minimum = minOf(MIN_FOCUS_MS, block.focusMs)

        return minOf(block.focusMs, available).takeIf { it >= minimum }
    }

    /** What to do when a block is due. [runningUntilMs] is the end of the running session. */
    fun decide(block: ScheduledBlock, nowMs: Long, runningUntilMs: Long?): PromptDecision {
        val waitUntil = runningUntilMs?.takeIf { it > nowMs }

        return when {
            focusMs(block, waitUntil ?: nowMs) == null -> PromptDecision.Missed
            waitUntil != null -> PromptDecision.Wait(waitUntil)
            else -> PromptDecision.Prompt
        }
    }

    /**
     * Decide what happens to each block after the schedule changed or the phone
     * restarted. [knownKeys] are the blocks from before: one that is already due
     * lost its alarm and prompts now, while a new block in a running slot was
     * just created by the user and stays quiet.
     */
    fun planSync(
        blocks: List<ScheduledBlock>,
        knownKeys: Set<String>,
        handledKeys: Set<String>,
        promptingKey: String?,
        nowMs: Long
    ): ScheduleSyncPlan {
        val open = blocks.filter { it.key !in handledKeys && it.key != promptingKey }
        val (future, due) = open.partition { it.startMs > nowMs }
        val (promptNow, skip) = due.partition { it.key in knownKeys && it.endMs > nowMs }

        return ScheduleSyncPlan(future, promptNow, skip)
    }
}
