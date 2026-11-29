package com.workstudio.mobile

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate

/** Weekly series (FR-REC / UC4), "more time offers" and history filters. */
class RecurringLogicTest {
    private val today = LocalDate.of(2026, 11, 29) // Sunday

    @Test
    fun datesFollowChosenWeekdays() {
        // Mon = 1, Wed = 3 between Mon Nov 30 and Sun Dec 13 -> 4 dates.
        val dates = RecurringLogic.dates(LocalDate.of(2026, 11, 30), LocalDate.of(2026, 12, 13), setOf(1, 3))
        assertEquals(listOf("2026-11-30", "2026-12-02", "2026-12-07", "2026-12-09"), dates.map { it.toString() })
    }

    @Test
    fun validSeriesHasNoProblem() {
        assertNull(RecurringLogic.problem("2026-11-30", "2026-12-28", setOf(1), "10:00", "11:00", today))
    }

    @Test
    fun invalidSeriesIsRejected() {
        assertEquals("The first date cannot be in the past.",
            RecurringLogic.problem("2026-11-28", "2026-12-28", setOf(1), "10:00", "11:00", today))
        assertEquals("The last date must not be earlier than the first date.",
            RecurringLogic.problem("2026-12-10", "2026-12-01", setOf(1), "10:00", "11:00", today))
        assertEquals("Choose at least one weekday.",
            RecurringLogic.problem("2026-11-30", "2026-12-28", emptySet(), "10:00", "11:00", today))
        assertEquals("\"To\" must be later than \"From\".",
            RecurringLogic.problem("2026-11-30", "2026-12-28", setOf(1), "11:00", "10:00", today))
        // Only Tuesday Dec 1 in the period, but Saturday is selected.
        assertEquals("The selected weekdays do not occur in this period.",
            RecurringLogic.problem("2026-12-01", "2026-12-01", setOf(6), "10:00", "11:00", today))
        assertTrue(RecurringLogic.problem("2026-11-30", "2027-12-01", setOf(1), "10:00", "11:00", today)!!.contains("26 weeks"))
    }

    @Test
    fun conflictsNeedAnAlternative() {
        val free = RecurringOccurrence("2026-11-30", "a", "Desk A1", true, null, "100.00", emptyList())
        val taken = RecurringOccurrence("2026-12-07", "a", "Desk A1", false, "BOOKING_CONFLICT", "100.00", emptyList())
        val preview = RecurringPreview(false, listOf(free, taken), "200.00", "UAH")
        assertEquals(listOf(taken), RecurringLogic.unresolved(preview, emptyMap()))
        assertTrue(RecurringLogic.unresolved(preview, mapOf("2026-12-07" to "b")).isEmpty())
    }

    @Test
    fun timeOffersKeepDurationAndAreNearest() {
        val ranges = listOf(FreeRange("08:00", "10:00"), FreeRange("12:00", "15:00"))
        // Requested 10:00–11:00 is booked: nearest later and earlier 1-hour slots.
        assertEquals(listOf(FreeRange("09:00", "10:00"), FreeRange("12:00", "13:00"), FreeRange("12:30", "13:30")),
            alternativeTimes(ranges, "10:00", "11:00"))
    }

    @Test
    fun timeOffersSkipRangesThatAreTooShort() {
        assertTrue(alternativeTimes(listOf(FreeRange("08:00", "09:00")), "10:00", "12:00").isEmpty())
        assertEquals(listOf(FreeRange("12:30", "14:30")),
            alternativeTimes(listOf(FreeRange("12:10", "14:45")), "10:00", "12:00"))
    }

    @Test
    fun historyPeriodsAndSearch() {
        assertEquals(today to LocalDate.of(2026, 12, 29), HistoryPeriod.NEXT_30.range(today))
        assertEquals(LocalDate.of(2026, 10, 30) to today, HistoryPeriod.LAST_30.range(today))
        val booking = Booking("id", "Desk A1", "Standard", "2026-12-01", "10:00", "11:00", "CONFIRMED", null,
            "100.00", "UAH", "SUCCEEDED", null, true, "LIQPAY_TEST", reference = "abc-123")
        assertTrue(booking.matches("desk a"))
        assertTrue(booking.matches("ABC"))
        assertTrue(!booking.matches("Meeting"))
    }

    private fun booking(id: String, date: String, status: String, reason: String? = null) =
        Booking(id, "Desk", "Standard", date, "10:00", "11:00", status, reason, "100.00", "UAH", null, null, false, null)

    @Test
    fun historyViewsFollowFrHis01() {
        // All + all statuses: one server-paginated request.
        assertEquals(HistoryPlan.Server(null), historyPlan(HistoryView.ALL, HistoryStatus.ALL))
        assertEquals(HistoryPlan.Server("CONFIRMED"), historyPlan(HistoryView.UPCOMING, HistoryStatus.CONFIRMED))
        // Upcoming/current = Pending Payment + Confirmed.
        assertEquals(listOf("PENDING_PAYMENT", "CONFIRMED"),
            (historyPlan(HistoryView.UPCOMING, HistoryStatus.ALL) as HistoryPlan.Merge).apiStatuses)
        // Past = Completed + Cancelled + Expired (Expired is CANCELLED/PAYMENT_TIMEOUT on the backend).
        assertEquals(listOf("COMPLETED", "CANCELLED"),
            (historyPlan(HistoryView.PAST, HistoryStatus.ALL) as HistoryPlan.Merge).apiStatuses)
    }

    @Test
    fun expiredIsSplitFromCancelledAndMergeIsNewestFirst() {
        val expired = booking("e", "2026-11-20", "CANCELLED", "PAYMENT_TIMEOUT")
        val cancelled = booking("c", "2026-11-25", "CANCELLED", "ADMINISTRATOR")
        val completed = booking("d", "2026-11-10", "COMPLETED")
        val expiredOnly = historyPlan(HistoryView.PAST, HistoryStatus.EXPIRED) as HistoryPlan.Merge
        assertEquals(listOf(expired), mergeHistory(listOf(listOf(expired, cancelled)), expiredOnly.accepted))
        val past = historyPlan(HistoryView.PAST, HistoryStatus.ALL) as HistoryPlan.Merge
        assertEquals(listOf("c", "e", "d"), mergeHistory(listOf(listOf(completed), listOf(expired, cancelled)), past.accepted).map { it.id })
    }
}
