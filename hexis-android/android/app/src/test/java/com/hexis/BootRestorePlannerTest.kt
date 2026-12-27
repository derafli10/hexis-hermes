package com.hexis

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class BootRestorePlannerTest {

    private val focusEnd = 1_000_000L
    private val breakDuration = 420_000L
    private val breakEnd = focusEnd + breakDuration

    private val focus = TimerSnapshot(
        state = "RUNNING_FOCUS",
        focusEndMs = focusEnd,
        breakDurationMs = breakDuration,
        breakStartMs = 0L,
        breakEndMs = 0L
    )

    private val onBreak = focus.copy(
        state = "RUNNING_BREAK",
        breakStartMs = focusEnd,
        breakEndMs = breakEnd
    )

    @Test
    fun `reschedules the Focus alarm while Focus is still running`() {
        assertEquals(
            BootRestorePlan("RUNNING_FOCUS", 0L, 0L, 0L, "focus_end_", focusEnd),
            BootRestorePlanner.plan(focus, focusEnd - 1)
        )
    }

    @Test
    fun `moves to Break when Focus ended while the phone was off`() {
        assertEquals(
            BootRestorePlan("RUNNING_BREAK", focusEnd, breakEnd, 0L, "break_end_", breakEnd),
            BootRestorePlanner.plan(focus, focusEnd)
        )
    }

    @Test
    fun `moves to IDLE without an alarm when Focus and Break were both missed`() {
        assertEquals(
            BootRestorePlan("IDLE", focusEnd, breakEnd, breakEnd, null, 0L),
            BootRestorePlanner.plan(focus, breakEnd)
        )
    }

    @Test
    fun `reschedules the Break alarm while Break is still running`() {
        assertEquals(
            BootRestorePlan("RUNNING_BREAK", focusEnd, breakEnd, 0L, "break_end_", breakEnd),
            BootRestorePlanner.plan(onBreak, breakEnd - 1)
        )
    }

    @Test
    fun `moves to IDLE without an alarm when Break was missed`() {
        assertEquals(
            BootRestorePlan("IDLE", focusEnd, breakEnd, breakEnd, null, 0L),
            BootRestorePlanner.plan(onBreak, breakEnd + 1)
        )
    }

    @Test
    fun `ignores sessions without a running phase`() {
        for (state in listOf(null, "", "PLANNED", "IDLE", "INTERRUPTED")) {
            assertNull(BootRestorePlanner.plan(focus.copy(state = state), 0L))
        }
    }

    @Test
    fun `ignores a session with missing deadlines`() {
        assertNull(BootRestorePlanner.plan(focus.copy(focusEndMs = 0L), 1L))
        assertNull(BootRestorePlanner.plan(focus.copy(breakDurationMs = 0L), focusEnd))
    }
}
