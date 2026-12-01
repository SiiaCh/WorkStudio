package com.workstudio.mobile

import java.time.LocalDate
import java.time.LocalTime

/** Weekly series request. [weekdays]: Monday = 1 … Sunday = 7 (backend recurringSchema). */
internal data class RecurringRequest(
    val workspaceId: String, val tariffId: String,
    val fromDate: String, val toDate: String,
    val weekdays: Set<Int>, val startTime: String, val endTime: String,
    /** date -> replacement workspaceId for a conflicting occurrence. */
    val alternatives: Map<String, String> = emptyMap()
)

internal object RecurringLogic {
    /** The series is limited on the client to keep the preview readable (server limit is larger). */
    const val MAX_WEEKS = 26L

    val weekdayLabels = listOf("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")

    /** Dates of the series in [from]..[to] that fall on [weekdays] (same rule as the server). */
    fun dates(from: LocalDate, to: LocalDate, weekdays: Set<Int>): List<LocalDate> {
        if (to.isBefore(from) || weekdays.isEmpty()) return emptyList()
        return generateSequence(from) { it.plusDays(1) }.takeWhile { !it.isAfter(to) }
            .filter { it.dayOfWeek.value in weekdays }.toList()
    }

    /** Client-side check before asking the server; null = looks valid. */
    fun problem(fromDate: String, toDate: String, weekdays: Set<Int>, start: String, end: String,
                today: LocalDate = todayInFacility()): String? {
        val from = runCatching { LocalDate.parse(fromDate) }.getOrNull() ?: return "Choose the first date."
        val to = runCatching { LocalDate.parse(toDate) }.getOrNull() ?: return "Choose the last date."
        val startTime = runCatching { LocalTime.parse(start) }.getOrNull() ?: return "Choose a valid start time."
        val endTime = runCatching { LocalTime.parse(end) }.getOrNull() ?: return "Choose a valid end time."
        return when {
            from.isBefore(today) -> "The first date cannot be in the past."
            to.isBefore(from) -> "The last date must not be earlier than the first date."
            to.isAfter(from.plusWeeks(MAX_WEEKS)) -> "A series can cover at most $MAX_WEEKS weeks."
            weekdays.isEmpty() -> "Choose at least one weekday."
            !endTime.isAfter(startTime) -> "\"To\" must be later than \"From\"."
            dates(from, to, weekdays).isEmpty() -> "The selected weekdays do not occur in this period."
            java.time.Duration.between(startTime,endTime).toMinutes() % 60L != 0L -> "Choose a positive whole-hour booking duration."
            else -> null
        }
    }

    /** Conflicting dates for which the client has not chosen a replacement workspace yet. */
    fun unresolved(preview: RecurringPreview, chosen: Map<String, String>): List<RecurringOccurrence> =
        preview.conflicts.filter { it.date !in chosen }
}

/**
 * "More time offers" for an occupied workspace: start times with the same duration as the requested
 * interval that fit into the free ranges, nearest to the requested start first, then in time order.
 */
internal fun alternativeTimes(ranges: List<FreeRange>, start: String, end: String, limit: Int = 3): List<FreeRange> {
    val from = runCatching { LocalTime.parse(start) }.getOrNull() ?: return emptyList()
    val to = runCatching { LocalTime.parse(end) }.getOrNull() ?: return emptyList()
    val minutes = (to.toSecondOfDay() - from.toSecondOfDay()) / 60
    if (minutes <= 0) return emptyList()
    val requested = from.toSecondOfDay() / 60
    val candidates = mutableListOf<Int>()
    for (range in ranges) {
        val rangeStart = runCatching { LocalTime.parse(range.startTime) }.getOrNull() ?: continue
        // "24:00" / "00:00" as an end means midnight.
        val rangeEnd = runCatching { LocalTime.parse(range.endTime).toSecondOfDay() / 60 }.getOrNull()
            ?.let { if (it == 0) 24 * 60 else it } ?: continue
        var candidate = (rangeStart.toSecondOfDay() / 60 + 29) / 30 * 30
        while (candidate + minutes <= rangeEnd) {
            if (candidate != requested) candidates += candidate
            candidate += 30
        }
    }
    fun clock(total: Int) = "%02d:%02d".format(total / 60 % 24, total % 60)
    // Alternate the nearest later and the nearest earlier start so the client sees both directions.
    val later = candidates.distinct().filter { it > requested }.sorted()
    val earlier = candidates.distinct().filter { it < requested }.sortedDescending()
    val picked = mutableListOf<Int>()
    var i = 0
    while (picked.size < limit && (i < later.size || i < earlier.size)) {
        later.getOrNull(i)?.let { if (picked.size < limit) picked += it }
        earlier.getOrNull(i)?.let { if (picked.size < limit) picked += it }
        i++
    }
    return picked.sorted().map { FreeRange(clock(it), clock(it + minutes)) }
}
