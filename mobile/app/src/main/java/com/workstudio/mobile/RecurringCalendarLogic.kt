package com.workstudio.mobile

import java.time.LocalDate
import java.time.YearMonth

internal fun recurringMonthDays(month: YearMonth): List<LocalDate?> {
    val leadingDays = month.atDay(1).dayOfWeek.value - 1
    val cellCount = ((leadingDays + month.lengthOfMonth() + 6) / 7) * 7
    return List(cellCount) { index ->
        val day = index - leadingDays + 1
        if (day in 1..month.lengthOfMonth()) month.atDay(day) else null
    }
}

internal fun nextRecurringConflict(dates: List<String>, selectedDate: String?): String? {
    val orderedDates = dates.sorted()
    return orderedDates.firstOrNull { selectedDate == null || it > selectedDate }
        ?: orderedDates.firstOrNull()
}
