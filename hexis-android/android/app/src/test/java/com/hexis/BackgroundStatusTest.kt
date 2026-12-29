package com.hexis

import org.junit.Assert.assertEquals
import org.junit.Test

class BackgroundStatusTest {

    private val next = ScheduledBlock(
        "b1", "Baca jurnal", "LOCK_IN", "2026-12-28", 15, 5_000L, 9_000L, 3_000L, 1_000L
    )

    private fun status(state: String?, next: ScheduledBlock? = this.next, now: Long = 1_000L) =
        BackgroundStatus.of(state, "Koding", 2_000L, 3_000L, next, now) { "@$it" }

    @Test
    fun `counts down the running focus and offers Cancel`() {
        assertEquals(
            BackgroundStatus("Fokus: Koding", "Selesai pukul @2000", 2_000L, TimerAction.CANCEL),
            status("RUNNING_FOCUS")
        )
    }

    @Test
    fun `counts down the running break and offers Skip Break`() {
        assertEquals(
            BackgroundStatus("Break", "Selesai pukul @3000", 3_000L, TimerAction.SKIP_BREAK),
            status("RUNNING_BREAK")
        )
    }

    @Test
    fun `shows the next block when no session is running`() {
        val expected = BackgroundStatus("Hexis aktif", "Berikutnya pukul @5000: Baca jurnal", null)

        assertEquals(expected, status(null))
        assertEquals(expected, status("IDLE"))
        // A phase that is already over must not leave a countdown below zero.
        assertEquals(expected, status("RUNNING_FOCUS", now = 2_000L))
        assertEquals(expected, status("RUNNING_BREAK", now = 3_000L))
    }

    @Test
    fun `says so when nothing is planned`() {
        assertEquals(
            BackgroundStatus("Hexis aktif", "Belum ada blok fokus berikutnya", null),
            status(null, next = null)
        )
    }
}
