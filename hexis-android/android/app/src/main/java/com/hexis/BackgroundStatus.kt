package com.hexis

/** The button on the permanent notification. [id] must match timerNotificationActions.ts. */
enum class TimerAction(val id: String, val label: String) {
    CANCEL("cancel", "Cancel"),
    SKIP_BREAK("skip_break", "Skip Break")
}

/**
 * What the permanent notification shows. [countdownToMs] and [action] are null
 * without a running phase.
 */
data class BackgroundStatus(
    val title: String,
    val text: String,
    val countdownToMs: Long?,
    val action: TimerAction? = null
) {
    companion object {
        fun of(
            state: String?,
            taskTitle: String,
            focusEndMs: Long,
            breakEndMs: Long,
            nextBlock: ScheduledBlock?,
            nowMs: Long,
            clock: (Long) -> String
        ): BackgroundStatus = when {
            state == "RUNNING_FOCUS" && focusEndMs > nowMs -> BackgroundStatus(
                "Fokus: $taskTitle", "Selesai pukul ${clock(focusEndMs)}", focusEndMs, TimerAction.CANCEL
            )
            state == "RUNNING_BREAK" && breakEndMs > nowMs -> BackgroundStatus(
                "Break", "Selesai pukul ${clock(breakEndMs)}", breakEndMs, TimerAction.SKIP_BREAK
            )
            nextBlock != null -> BackgroundStatus(
                "Hexis aktif",
                "Berikutnya pukul ${clock(nextBlock.startMs)}: ${nextBlock.taskTitle}",
                null
            )
            else -> BackgroundStatus("Hexis aktif", "Belum ada blok fokus berikutnya", null)
        }
    }
}
