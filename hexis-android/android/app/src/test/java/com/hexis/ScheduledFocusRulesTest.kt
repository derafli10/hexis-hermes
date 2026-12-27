package com.hexis

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ScheduledFocusRulesTest {

    private val minute = 60_000L
    private val nine = 1_000_000_000L

    /** Lock-In at 09:00: 23 minutes focus, 7 minutes break. */
    private val block = ScheduledBlock(
        blockId = "b1",
        taskTitle = "Baca jurnal",
        blockType = "LOCK_IN",
        logicalDay = "2026-12-27",
        slotIndex = 12,
        startMs = nine,
        endMs = nine + 30 * minute,
        focusMs = 23 * minute,
        breakMs = 7 * minute
    )

    private fun at(minutes: Int) = nine + minutes * minute

    private fun focusMinutes(startMinute: Int) =
        ScheduledFocusRules.focusMs(block, at(startMinute))?.div(minute)

    @Test
    fun `starting late shortens only the focus`() {
        assertEquals(23L, focusMinutes(0))
        assertEquals(22L, focusMinutes(1))
        assertEquals(13L, focusMinutes(10))
    }

    @Test
    fun `focus shorter than five minutes is not started`() {
        assertEquals(5L, focusMinutes(18))
        assertNull(focusMinutes(19))
        assertNull(focusMinutes(40))
    }

    @Test
    fun `focus is never longer than normal`() {
        val short = block.copy(focusMs = 10 * minute)
        assertEquals(10 * minute, ScheduledFocusRules.focusMs(short, at(1)))
    }

    @Test
    fun `a normal focus below five minutes may still start in full`() {
        val test = block.copy(focusMs = minute, breakMs = minute)
        assertEquals(minute, ScheduledFocusRules.focusMs(test, at(28)))
        assertNull(ScheduledFocusRules.focusMs(test, at(28) + 1))
    }

    @Test
    fun `prompts when nothing is running`() {
        assertEquals(PromptDecision.Prompt, ScheduledFocusRules.decide(block, at(0), null))
    }

    @Test
    fun `a break that ends exactly now does not count as running`() {
        assertEquals(PromptDecision.Prompt, ScheduledFocusRules.decide(block, at(0), at(0)))
    }

    @Test
    fun `waits for the running session`() {
        assertEquals(
            PromptDecision.Wait(at(6)),
            ScheduledFocusRules.decide(block, at(0), at(6))
        )
    }

    @Test
    fun `is missed when the running session leaves too little time`() {
        assertEquals(PromptDecision.Missed, ScheduledFocusRules.decide(block, at(0), at(20)))
    }

    @Test
    fun `is missed when the block is nearly over`() {
        assertEquals(PromptDecision.Missed, ScheduledFocusRules.decide(block, at(25), null))
    }

    private fun plan(
        now: Long,
        known: Set<String> = emptySet(),
        handled: Set<String> = emptySet(),
        prompting: String? = null
    ) = ScheduledFocusRules.planSync(listOf(block), known, handled, prompting, now)

    private val nothing = ScheduleSyncPlan(emptyList(), emptyList(), emptyList())

    @Test
    fun `schedules a future block`() {
        assertEquals(nothing.copy(schedule = listOf(block)), plan(at(-10)))
    }

    @Test
    fun `does not prompt for a block created in the running slot`() {
        assertEquals(nothing.copy(skip = listOf(block)), plan(at(10)))
    }

    @Test
    fun `prompts for a known block whose alarm was lost`() {
        assertEquals(
            nothing.copy(promptNow = listOf(block)),
            plan(at(3), known = setOf(block.key))
        )
    }

    @Test
    fun `skips a known block that is over`() {
        assertEquals(
            nothing.copy(skip = listOf(block)),
            plan(at(30), known = setOf(block.key))
        )
    }

    @Test
    fun `leaves handled and prompting blocks alone`() {
        assertEquals(nothing, plan(at(-10), handled = setOf(block.key)))
        assertEquals(nothing, plan(at(0), known = setOf(block.key), prompting = block.key))
    }

    @Test
    fun `a moved block gets a new key`() {
        val moved = block.copy(startMs = at(60), endMs = at(90))
        assertEquals(
            listOf(moved),
            ScheduledFocusRules.planSync(
                listOf(moved), setOf(block.key), setOf(block.key), null, at(5)
            ).schedule
        )
    }
}
