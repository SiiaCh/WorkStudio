package com.workstudio.mobile

import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.time.LocalDate
import java.time.YearMonth

@Composable
internal fun RecurringPreviewCalendar(
    preview: RecurringPreview, firstDate: String, lastDate: String,
    startTime: String, endTime: String, chosen: Map<String, String>,
    onChoose: (String, String) -> Unit
) {
    val firstMonth = YearMonth.from(LocalDate.parse(firstDate))
    val lastMonth = YearMonth.from(LocalDate.parse(lastDate))
    var monthText by rememberSaveable(preview, firstDate, lastDate) { mutableStateOf(firstMonth.toString()) }
    var selectedDate by rememberSaveable(preview, firstDate, lastDate) {
        mutableStateOf(preview.occurrences.minByOrNull { it.date }?.date)
    }
    val month = YearMonth.parse(monthText)
    val byDate = remember(preview) { preview.occurrences.associateBy { it.date } }
    val conflicts = RecurringLogic.unresolved(preview, chosen).map { it.date }

    fun selectMonth(nextMonth: YearMonth) {
        monthText = nextMonth.toString()
        selectedDate = byDate.keys.sorted().firstOrNull { it.startsWith(monthText) }
    }

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Surface(color = Color.White, shape = CardShape, modifier = Modifier.fillMaxWidth().border(1.dp, WorkColors.Ink, CardShape)) {
            Column(Modifier.padding(10.dp)) {
                CalendarPeriodHeader(
                    title = periodTitle(CalendarView.MONTH, month.atDay(1)),
                    previousEnabled = month > firstMonth, nextEnabled = month < lastMonth,
                    onPrevious = { selectMonth(month.minusMonths(1)) },
                    onNext = { selectMonth(month.plusMonths(1)) }
                )
                CalendarWeekdayLabels()
                recurringMonthDays(month).chunked(7).forEach { week ->
                    Row {
                        week.forEach { date ->
                            if (date == null) {
                                Spacer(Modifier.weight(1f).aspectRatio(1f))
                            } else {
                                val occurrence = byDate[date.toString()]
                                val available = occurrence?.available == true
                                val selected = selectedDate == date.toString()
                                val label = when {
                                    occurrence == null -> "Not in this series"
                                    available -> "Available"
                                    chosen[occurrence.date] != null -> "Conflict, alternative selected"
                                    else -> "Conflict, choose an alternative"
                                }
                                CalendarDay(
                                    day = date.dayOfMonth, isToday = date == todayInFacility(),
                                    isSelected = selected, isPast = occurrence == null, statuses = emptyList(),
                                    modifier = Modifier.weight(1f).semantics { contentDescription = "$date: $label" },
                                    onClick = { selectedDate = date.toString() }, enabled = occurrence != null,
                                    indicatorColors = when {
                                        occurrence == null -> emptyList()
                                        available -> listOf(WorkColors.DarkGreen)
                                        else -> listOf(WorkColors.Red)
                                    }
                                )
                            }
                        }
                    }
                }
                Row(Modifier.padding(top = 6.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                    LegendDot(WorkColors.DarkGreen, "Available")
                    LegendDot(WorkColors.Red, "Conflict")
                }
                Text("Tap a booking date for details. Selected alternatives are rechecked on confirmation.", fontSize = 11.sp, color = WorkColors.Muted)
            }
        }
        if (conflicts.isNotEmpty()) {
            SecondaryButton("Review unresolved conflicts (${conflicts.size})", onClick = {
                nextRecurringConflict(conflicts, selectedDate)?.let { date ->
                    selectedDate = date
                    monthText = YearMonth.from(LocalDate.parse(date)).toString()
                }
            })
        }
        val occurrence = byDate[selectedDate]
        if (occurrence != null) {
            Text("$startTime\u2013$endTime", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = WorkColors.Ink)
            chosen[occurrence.date]?.let { chosenId ->
                occurrence.alternatives.firstOrNull { it.id == chosenId }?.let { alternative ->
                    Text("Selected alternative: ${alternative.name}", fontSize = 12.sp, color = WorkColors.DarkGreen)
                }
            }
            OccurrenceRow(occurrence, chosen[occurrence.date]) { onChoose(occurrence.date, it) }
        } else {
            Text("No booking dates in this month.", fontSize = 12.sp, color = WorkColors.Muted)
        }
    }
}

