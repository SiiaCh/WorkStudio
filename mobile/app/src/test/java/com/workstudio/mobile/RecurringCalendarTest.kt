package com.workstudio.mobile

import org.junit.Assert.*
import org.junit.Test
import java.time.LocalDate
import java.time.YearMonth

class RecurringCalendarTest {
    @Test fun mondayFirstGridKeepsMonthDaysInOrder() {
        val cells = recurringMonthDays(YearMonth.of(2027, 1))
        assertEquals(35, cells.size)
        assertTrue(cells.take(4).all { it == null })
        assertEquals(LocalDate.of(2027, 1, 1), cells[4])
        assertEquals((1..31).toList(), cells.filterNotNull().map { it.dayOfMonth })
    }

    @Test fun leapMonthIncludesFebruary29() {
        val dates = recurringMonthDays(YearMonth.of(2028, 2)).filterNotNull()
        assertEquals(29, dates.size)
        assertEquals(LocalDate.of(2028, 2, 29), dates.last())
    }

    @Test fun monthGridHasOnlyCompleteWeeksAndNoAdjacentMonthDates() {
        for (year in 2026..2028) for (month in 1..12) {
            val expected = YearMonth.of(year, month)
            val cells = recurringMonthDays(expected)
            assertEquals(0, cells.size % 7)
            assertTrue(cells.filterNotNull().all { YearMonth.from(it) == expected })
            assertEquals(expected.lengthOfMonth(), cells.filterNotNull().size)
        }
    }

    @Test fun conflictNavigationCrossesMonthsAndWraps() {
        val dates = listOf("2027-01-04", "2026-12-28", "2027-02-01")
        assertEquals("2026-12-28", nextRecurringConflict(dates, null))
        assertEquals("2027-01-04", nextRecurringConflict(dates, "2026-12-28"))
        assertEquals("2027-02-01", nextRecurringConflict(dates, "2027-01-04"))
        assertEquals("2026-12-28", nextRecurringConflict(dates, "2027-02-01"))
        assertEquals(listOf("2027-01-04", "2026-12-28", "2027-02-01"), dates)
    }

    @Test fun noUnresolvedConflictsHasNoNavigationTarget() {
        assertNull(nextRecurringConflict(emptyList(), "2027-01-04"))
    }
}
