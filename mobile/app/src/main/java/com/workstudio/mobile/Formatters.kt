package com.workstudio.mobile

import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/** The coworking facility timezone (backend FACILITY_TIME_ZONE). */
internal val FacilityZone: ZoneId = ZoneId.of("Europe/Kyiv")

private val weekdayKeys = listOf("MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN")

internal fun todayInFacility(): LocalDate = LocalDate.now(FacilityZone)

/** Backend schedule key (MON..SUN) for a local date. */
internal fun weekdayKey(date: String): String? = try {
    weekdayKeys[LocalDate.parse(date).dayOfWeek.value - 1]
} catch (_: Exception) { null }

/** "12.50" -> "12.50", "250.00" -> "250". */
internal fun moneyLabel(raw: String): String = raw.removeSuffix(".00").ifEmpty { "0" }

internal fun displayDate(raw: String, today: LocalDate = todayInFacility()): String = try {
    val chosen = LocalDate.parse(raw)
    val label = chosen.format(DateTimeFormatter.ofPattern("EEE, MMM d", Locale.ENGLISH))
    when (chosen) {
        today -> "Today, $label"
        today.plusDays(1) -> "Tomorrow, $label"
        else -> label
    }
} catch (_: Exception) { raw }

/** ISO instant -> facility-local HH:mm, or null. */
internal fun localClock(iso: String?): String? = try {
    if (iso.isNullOrBlank()) null else Instant.parse(iso).atZone(FacilityZone).format(DateTimeFormatter.ofPattern("HH:mm"))
} catch (_: Exception) { null }

internal fun secondsUntil(iso: String?, nowEpochSeconds: Long): Long = try {
    if (iso.isNullOrBlank()) 0L else (Instant.parse(iso).epochSecond - nowEpochSeconds).coerceAtLeast(0L)
} catch (_: Exception) { 0L }

internal fun countdown(seconds: Long): String = "%02d:%02d".format(seconds / 60, seconds % 60)

/** Half-hour options inside opening hours (08:00–22:00 when unknown). */
internal fun timeOptions(hours: OpeningHours?): List<String> {
    val open = runCatching { LocalTime.parse(hours?.open ?: "08:00") }.getOrDefault(LocalTime.of(8, 0))
    val close = runCatching { LocalTime.parse(hours?.close ?: "22:00") }.getOrDefault(LocalTime.of(22, 0))
    val result = mutableListOf<String>()
    var t = if (open.minute % 30 == 0) open else open.withMinute(if (open.minute < 30) 30 else 0).plusHours(if (open.minute < 30) 0 else 1)
    while (!t.isAfter(close)) {
        result += t.toString()
        if (t.hour == 23 && t.minute == 30) break
        t = t.plusMinutes(30)
    }
    return result
}

/** One hour after the range start, clipped to the range end. */
internal fun suggestedEnd(range: FreeRange): String = try {
    val from = LocalTime.parse(range.startTime)
    val limit = LocalTime.parse(range.endTime)
    val candidate = from.plusHours(1)
    (if (candidate.isAfter(limit) || candidate.isBefore(from)) limit else candidate).toString()
} catch (_: Exception) { range.endTime }

// ---------- status texts (PENDING_PAYMENT is never presented as confirmed) ----------

internal fun bookingStatusLabel(status: String, cancellationReason: String?): String = when (status) {
    "PENDING_PAYMENT" -> "Awaiting payment"
    "CONFIRMED" -> "Confirmed"
    "COMPLETED" -> "Completed"
    "CANCELLED" -> when (cancellationReason) {
        "PAYMENT_TIMEOUT" -> "Cancelled · not paid in time"
        "ADMINISTRATOR" -> "Cancelled by administrator"
        else -> "Cancelled"
    }
    else -> status
}

internal fun paymentStatusLabel(status: String?): String = when (status) {
    null -> "Not paid"
    "PENDING" -> "In progress — waiting for LiqPay result"
    "SUCCEEDED" -> "Paid"
    "FAILED" -> "Failed — you can retry before the deadline"
    "REQUIRES_REVIEW" -> "Under operator review"
    else -> status
}

/** Why a workspace is not free for the selected interval (availability unavailableReason). */
internal fun unavailableReasonLabel(reason: String?, status: String): String = when (reason) {
    "OCCUPANCY_CONFLICT" -> "Temporarily occupied for this time"
    "BOOKING_CONFLICT" -> "Already booked for this time"
    "WORKSPACE_OCCUPIED_NOW" -> "Occupied right now"
    "WORKSPACE_UNAVAILABLE" -> "Currently unavailable"
    "FACILITY_CLOSED" -> "Coworking is closed at this time"
    "INTERVAL_IN_PAST" -> "This time has already passed"
    else -> if (status == "UNAVAILABLE") "Currently unavailable" else "Not free for this time"
}

internal fun freeRangesEmptyLabel(reason: String?): String = when (reason) {
    "WORKSPACE_UNAVAILABLE" -> "This workspace is unavailable for booking."
    "FACILITY_CLOSED" -> "The coworking is closed on this date or no time remains today."
    "NO_AVAILABLE_RANGES" -> "No free time left on this date. Try another day."
    else -> "No free time ranges for this date."
}

// ---------- booking calendar periods (TC-13: Day / Week / Month) ----------

internal enum class CalendarView(val label: String) { DAY("Day"), WEEK("Week"), MONTH("Month") }

/** Inclusive date range shown for [view] around [anchor]; weeks start on Monday. */
internal fun calendarRange(view: CalendarView, anchor: LocalDate): Pair<LocalDate, LocalDate> = when (view) {
    CalendarView.DAY -> anchor to anchor
    CalendarView.WEEK -> anchor.minusDays(anchor.dayOfWeek.value - 1L).let { it to it.plusDays(6) }
    CalendarView.MONTH -> anchor.withDayOfMonth(1).let { it to it.plusMonths(1).minusDays(1) }
}

/** Moves [anchor] by [steps] periods of [view]. */
internal fun shiftPeriod(view: CalendarView, anchor: LocalDate, steps: Long): LocalDate = when (view) {
    CalendarView.DAY -> anchor.plusDays(steps)
    CalendarView.WEEK -> anchor.plusWeeks(steps)
    CalendarView.MONTH -> anchor.plusMonths(steps)
}

internal fun periodTitle(view: CalendarView, anchor: LocalDate): String {
    val (from, to) = calendarRange(view, anchor)
    return when (view) {
        CalendarView.DAY -> from.format(DateTimeFormatter.ofPattern("EEE, MMM d yyyy", Locale.ENGLISH))
        CalendarView.WEEK -> from.format(DateTimeFormatter.ofPattern("MMM d", Locale.ENGLISH)) + " – " +
            to.format(DateTimeFormatter.ofPattern("MMM d", Locale.ENGLISH))
        CalendarView.MONTH -> from.format(DateTimeFormatter.ofPattern("LLLL yyyy", Locale.ENGLISH))
    }
}

// ---------- booking history filters (FR-HIS, UC5) ----------

/**
 * Individual status filter. The backend has no separate EXPIRED status: an unpaid hold becomes
 * CANCELLED with cancellationReason PAYMENT_TIMEOUT, so Cancelled / Expired are split on the client.
 */
internal enum class HistoryStatus(val label: String, val apiValue: String?, val accepts: (Booking) -> Boolean) {
    ALL("All statuses", null, { true }),
    PENDING("Awaiting payment", "PENDING_PAYMENT", { it.status == "PENDING_PAYMENT" }),
    CONFIRMED("Confirmed", "CONFIRMED", { it.status == "CONFIRMED" }),
    COMPLETED("Completed", "COMPLETED", { it.status == "COMPLETED" }),
    CANCELLED("Cancelled", "CANCELLED", { it.status == "CANCELLED" && it.cancellationReason != "PAYMENT_TIMEOUT" }),
    EXPIRED("Expired", "CANCELLED", { it.status == "CANCELLED" && it.cancellationReason == "PAYMENT_TIMEOUT" });

    /** The server filter alone is exact (no client-side split needed). */
    val serverExact: Boolean get() = this != CANCELLED && this != EXPIRED
}

/** Lifecycle view of FR-HIS-01: All, Upcoming/Current, History/Past. */
internal enum class HistoryView(val label: String, val statuses: List<HistoryStatus>) {
    ALL("All", listOf(HistoryStatus.PENDING, HistoryStatus.CONFIRMED, HistoryStatus.COMPLETED, HistoryStatus.CANCELLED, HistoryStatus.EXPIRED)),
    UPCOMING("Upcoming / current", listOf(HistoryStatus.PENDING, HistoryStatus.CONFIRMED)),
    PAST("Past", listOf(HistoryStatus.COMPLETED, HistoryStatus.CANCELLED, HistoryStatus.EXPIRED))
}

/** How to load the list: one server-paginated request, or several status requests merged on the client. */
internal sealed interface HistoryPlan {
    data class Server(val apiStatus: String?) : HistoryPlan
    data class Merge(val apiStatuses: List<String>, val accepted: List<HistoryStatus>) : HistoryPlan
}

internal fun historyPlan(view: HistoryView, status: HistoryStatus): HistoryPlan {
    val wanted = if (status == HistoryStatus.ALL) view.statuses else listOf(status)
    return when {
        status == HistoryStatus.ALL && view == HistoryView.ALL -> HistoryPlan.Server(null)
        wanted.size == 1 && wanted[0].serverExact -> HistoryPlan.Server(wanted[0].apiValue)
        else -> HistoryPlan.Merge(wanted.mapNotNull { it.apiValue }.distinct(), wanted)
    }
}

/** Merged lists: keep accepted statuses, newest start first (as the server sorts). */
internal fun mergeHistory(lists: List<List<Booking>>, accepted: List<HistoryStatus>): List<Booking> =
    lists.flatten().distinctBy { it.id }.filter { b -> accepted.any { it.accepts(b) } }
        .sortedWith(compareByDescending<Booking> { it.date }.thenByDescending { it.startTime })

internal enum class HistoryPeriod(val label: String) {
    ALL("Any date"), NEXT_30("Next 30 days"), LAST_30("Last 30 days"), LAST_90("Last 3 months");

    /** Inclusive fromDate / toDate (booking date) sent to the server (null = open end). */
    fun range(today: LocalDate): Pair<LocalDate?, LocalDate?> = when (this) {
        ALL -> null to null
        NEXT_30 -> today to today.plusDays(30)
        LAST_30 -> today.minusDays(30) to today
        LAST_90 -> today.minusMonths(3) to today
    }
}

// ---------- profile form ----------

internal object ProfileValidation {
    private val phonePattern = Regex("""^\+?[0-9(][0-9 ()-]{6,18}[0-9]$""")

    /** Name rules match registration; phone is optional (digits, spaces, (), -, leading +). */
    fun message(name: String, phone: String): String? = when {
        name.isBlank() -> "Enter your name."
        name.trim().length > 100 -> "Name must be at most 100 characters."
        phone.isNotBlank() && !phonePattern.matches(phone.trim()) -> "Enter a valid phone number, e.g. +380 67 123 45 67."
        else -> null
    }

    fun initials(name: String): String =
        name.trim().split(Regex("\\s+")).filter { it.isNotEmpty() }.take(2).joinToString("") { it.first().uppercase() }.ifEmpty { "?" }
}

/** All occurrences of one weekly series in date order (booking details, Sprint #3 demo). */
internal fun seriesOccurrences(bookings: List<Booking>, seriesId: String): List<Booking> =
    bookings.filter { it.seriesId == seriesId }.distinctBy { it.id }.sortedWith(compareBy({ it.date }, { it.startTime }))

/**
 * Sprint #3 demo: "get rid of previous time stamps" — for today only times after now are offered
 * (rounded up to the next half hour). [options] come from [timeOptions].
 */
internal fun upcomingTimeOptions(options: List<String>, date: String, now: java.time.ZonedDateTime = java.time.ZonedDateTime.now(FacilityZone)): List<String> {
    val day = runCatching { LocalDate.parse(date) }.getOrNull() ?: return options
    val today = now.withZoneSameInstant(FacilityZone).toLocalDate()
    if (day != today) return options
    val current = now.withZoneSameInstant(FacilityZone).toLocalTime()
    return options.filter { runCatching { LocalTime.parse(it) }.getOrNull()?.isAfter(current) == true }
}

private fun minutesOf(clock: String): Int? = runCatching { LocalTime.parse(clock).toSecondOfDay() / 60 }.getOrNull()

/**
 * "To" choices for a chosen "From": only later times that give a whole number of hours
 * (backend rule since Sprint 3: positive whole-hour duration). [all] = every option of the day.
 */
internal fun endTimeOptions(all: List<String>, start: String): List<String> {
    val from = minutesOf(start) ?: return emptyList()
    return all.filter { option -> minutesOf(option)?.let { it > from && (it - from) % 60 == 0 } == true }
}

/** "From" choices: times that still have at least one valid "To" (the closing time itself is not a start). */
internal fun startTimeOptions(all: List<String>): List<String> = all.filter { endTimeOptions(all, it).isNotEmpty() }

/** Keeps "To" valid when "From" changes: the same end if still allowed, otherwise one hour after the start. */
internal fun adjustedEnd(all: List<String>, start: String, end: String): String {
    val allowed = endTimeOptions(all, start)
    return if (end in allowed) end else allowed.firstOrNull() ?: end
}

/** Case-insensitive search inside the loaded history page. */
internal fun Booking.matches(query: String): Boolean {
    val q = query.trim()
    if (q.isEmpty()) return true
    return listOf(workspaceName, tariffName, reference, date).any { it.contains(q, ignoreCase = true) }
}
