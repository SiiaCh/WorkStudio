package com.workstudio.mobile

import org.junit.Assert.assertEquals
import org.junit.Test
import java.time.LocalDateTime
import java.time.ZoneId

/** Sprint #3 demo changes: no past time stamps for today, all dates of a weekly series. */
class Sprint3DemoTest {
    private val kyiv = ZoneId.of("Europe/Kyiv")
    private val options = listOf("08:00", "08:30", "09:00", "09:30", "10:00", "10:30")

    @Test
    fun todayHidesPastTimes() {
        val now = LocalDateTime.of(2026, 12, 12, 9, 10).atZone(kyiv)
        assertEquals(listOf("09:30", "10:00", "10:30"), upcomingTimeOptions(options, "2026-12-12", now))
        // Exactly on a half hour: that time has started, so it is not offered either.
        val onTheDot = LocalDateTime.of(2026, 12, 12, 10, 0).atZone(kyiv)
        assertEquals(listOf("10:30"), upcomingTimeOptions(options, "2026-12-12", onTheDot))
    }

    @Test
    fun otherDaysKeepAllTimes() {
        val now = LocalDateTime.of(2026, 12, 12, 9, 10).atZone(kyiv)
        assertEquals(options, upcomingTimeOptions(options, "2026-12-13", now))
    }

    @Test
    fun toOffersOnlyWholeHoursAfterFrom() {
        val day = timeOptions(OpeningHours("08:00", "12:00"))
        assertEquals(listOf("10:30", "11:30"), endTimeOptions(day, "09:30"))
        assertEquals(emptyList<String>(), endTimeOptions(day, "11:30"))
        // 11:30 and the closing time cannot start a whole-hour booking.
        assertEquals(listOf("08:00", "08:30", "09:00", "09:30", "10:00", "10:30", "11:00"), startTimeOptions(day))
    }

    @Test
    fun endFollowsStart() {
        val day = timeOptions(OpeningHours("08:00", "12:00"))
        assertEquals("11:00", adjustedEnd(day, "09:00", "11:00"))   // still valid: kept
        assertEquals("10:30", adjustedEnd(day, "09:30", "11:00"))   // not whole hours: start + 1h
        assertEquals("12:00", adjustedEnd(day, "11:00", "10:00"))   // before start: start + 1h
    }

    @Test
    fun afterClosingNothingIsLeftToday() {
        val day = timeOptions(OpeningHours("08:00", "22:00"))
        val late = LocalDateTime.of(2026, 12, 12, 22, 45).atZone(kyiv)
        assertEquals(emptyList<String>(), upcomingTimeOptions(startTimeOptions(day), "2026-12-12", late))
    }

    private fun booking(id: String, date: String, series: String?) = Booking(
        id, "Desk A1", "Standard", date, "10:00", "11:00", "PENDING_PAYMENT", null, "100.00", "UAH",
        null, null, true, null, isRecurring = series != null, seriesId = series
    )

    @Test
    fun seriesListsEveryDateInOrder() {
        val list = listOf(booking("c", "2026-12-28", "s1"), booking("x", "2026-12-20", null),
            booking("a", "2026-12-14", "s1"), booking("b", "2026-12-21", "s1"), booking("y", "2026-12-15", "s2"))
        assertEquals(listOf("a", "b", "c"), seriesOccurrences(list, "s1").map { it.id })
    }
}
