package com.hexis

/** Timer fields needed to resume a session after a reboot. */
data class TimerSnapshot(
    val state: String?,
    val focusEndMs: Long,
    val breakDurationMs: Long,
    val breakStartMs: Long,
    val breakEndMs: Long
)

/** State to persist, plus the next alarm. [alarmPrefix] is null when no alarm is due. */
data class BootRestorePlan(
    val state: String,
    val breakStartMs: Long,
    val breakEndMs: Long,
    val idleStartMs: Long,
    val alarmPrefix: String?,
    val alarmAtMs: Long
)

/**
 * Decides how a session continues after a reboot.
 *
 * Phases that ended while the device was off are skipped using their original
 * deadlines. Their alarms do not ring retroactively.
 */
object BootRestorePlanner {

    fun plan(snapshot: TimerSnapshot, nowMs: Long): BootRestorePlan? {
        val breakStart: Long
        val breakEnd: Long

        when (snapshot.state) {
            "RUNNING_FOCUS" -> {
                if (snapshot.focusEndMs <= 0L) return null

                if (snapshot.focusEndMs > nowMs) {
                    return BootRestorePlan(
                        state = "RUNNING_FOCUS",
                        breakStartMs = 0L,
                        breakEndMs = 0L,
                        idleStartMs = 0L,
                        alarmPrefix = "focus_end_",
                        alarmAtMs = snapshot.focusEndMs
                    )
                }

                if (snapshot.breakDurationMs <= 0L) return null

                breakStart = snapshot.focusEndMs
                breakEnd = breakStart + snapshot.breakDurationMs
            }

            "RUNNING_BREAK" -> {
                if (snapshot.breakEndMs <= 0L) return null

                breakStart = snapshot.breakStartMs
                breakEnd = snapshot.breakEndMs
            }

            else -> return null
        }

        val breakRunning = breakEnd > nowMs

        return BootRestorePlan(
            state = if (breakRunning) "RUNNING_BREAK" else "IDLE",
            breakStartMs = breakStart,
            breakEndMs = breakEnd,
            idleStartMs = if (breakRunning) 0L else breakEnd,
            alarmPrefix = if (breakRunning) "break_end_" else null,
            alarmAtMs = if (breakRunning) breakEnd else 0L
        )
    }
}
