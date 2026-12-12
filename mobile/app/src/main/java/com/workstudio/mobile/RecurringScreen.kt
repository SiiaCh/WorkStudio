package com.workstudio.mobile

import android.app.DatePickerDialog
import android.content.Context
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.ZoneId

/** Native date picker that blocks dates before [min] (facility-local). */
internal fun showDatePicker(context: Context, value: String, min: LocalDate = todayInFacility(), onPick: (String) -> Unit) {
    val current = runCatching { LocalDate.parse(value) }.getOrDefault(min)
    DatePickerDialog(context, { _, year, month, day ->
        onPick(LocalDate.of(year, month + 1, day).toString())
    }, current.year, current.monthValue - 1, current.dayOfMonth).apply {
        datePicker.minDate = min.atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli()
    }.show()
}

/**
 * Weekly (recurring) booking — SRS 3.2.4 / FR-REC, UC4.
 * 1) the client sets workspace, tariff, first/last date, weekdays and time;
 * 2) the server previews every occurrence (nothing is reserved);
 * 3) for each conflicting date the client picks a free alternative workspace or changes the settings;
 * 4) the whole series is created atomically; every date is a separate booking paid on its own.
 */
@Composable
internal fun RecurringBookingScreen(
    token: String, workspaces: List<Workspace>, initialWorkspaceId: String?,
    initialStart: String, initialEnd: String, hours: OpeningHours?,
    onBack: () -> Unit, onCreated: (RecurringResult) -> Unit, onError: (Exception) -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val today = todayInFacility()
    val bookable = workspaces.filter { it.status != "UNAVAILABLE" }

    var workspaceId by rememberSaveable { mutableStateOf(initialWorkspaceId ?: bookable.firstOrNull()?.id.orEmpty()) }
    var tariffId by rememberSaveable { mutableStateOf("") }
    var fromDate by rememberSaveable { mutableStateOf(today.plusDays(1).toString()) }
    var toDate by rememberSaveable { mutableStateOf(today.plusDays(1).plusWeeks(4).toString()) }
    var weekdays by rememberSaveable { mutableStateOf(listOf(today.plusDays(1).dayOfWeek.value)) }
    var start by rememberSaveable { mutableStateOf(initialStart) }
    var end by rememberSaveable { mutableStateOf(initialEnd) }

    var tariffs by remember { mutableStateOf<List<Tariff>?>(null) }
    var preview by remember { mutableStateOf<RecurringPreview?>(null) }
    var chosen by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
    var busy by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf("") }

    LaunchedEffect(token) {
        try {
            val list = WorkApi.tariffs(token)
            tariffs = list
            if (tariffId.isBlank() || list.none { it.id == tariffId }) tariffId = list.firstOrNull()?.id.orEmpty()
        } catch (e: CancellationException) { throw e }
        catch (e: Exception) { onError(e); tariffs = emptyList() }
    }
    // Any change of the settings makes the previous check outdated.
    LaunchedEffect(workspaceId, tariffId, fromDate, toDate, weekdays, start, end) {
        preview = null
        chosen = emptyMap()
        message = ""
    }

    val weekdaySet = weekdays.toSet()
    val problem = RecurringLogic.problem(fromDate, toDate, weekdaySet, start, end, today)
        ?: if (workspaceId.isBlank()) "Choose a workspace." else if (tariffId.isBlank()) "Choose a tariff." else null
    val count = runCatching { RecurringLogic.dates(LocalDate.parse(fromDate), LocalDate.parse(toDate), weekdaySet).size }.getOrDefault(0)
    val tariff = tariffs?.firstOrNull { it.id == tariffId }
    fun request() = RecurringRequest(workspaceId, tariffId, fromDate, toDate, weekdaySet, start, end, chosen)

    fun check() {
        busy = true
        message = ""
        scope.launch {
            try { preview = WorkApi.recurringPreview(token, request()) }
            catch (e: CancellationException) { throw e }
            catch (e: Exception) { if (e.isUnauthenticated) onError(e) else message = e.userMessage() }
            finally { busy = false }
        }
    }

    Column(Modifier.fillMaxSize().background(WorkColors.Background)) {
        LazyColumn(
            modifier = Modifier.weight(1f),
            contentPadding = PaddingValues(horizontal = 18.dp, vertical = 16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            item {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    TextButton(onClick = onBack, contentPadding = PaddingValues(0.dp)) {
                        Text("←", fontSize = 22.sp, color = WorkColors.Ink, fontWeight = FontWeight.Bold)
                    }
                    Spacer(Modifier.width(6.dp))
                    Column {
                        Text("Weekly booking", fontSize = 21.sp, color = WorkColors.Ink, fontWeight = FontWeight.ExtraBold)
                        Text("Book the same time on chosen weekdays", fontSize = 12.sp, color = WorkColors.Ink)
                    }
                }
            }
            item {
                FieldLabel("Workspace")
                Dropdown(
                    value = bookable.firstOrNull { it.id == workspaceId }?.let { "${it.name} · ${it.location}" } ?: "Choose a workspace",
                    options = bookable.map { it.id to "${it.name} · ${it.location}" }, onSelect = { workspaceId = it }
                )
                Spacer(Modifier.height(10.dp))
                FieldLabel("Tariff")
                when (val list = tariffs) {
                    null -> LinearProgressIndicator(Modifier.fillMaxWidth(), color = WorkColors.Blue)
                    else -> Dropdown(
                        value = tariff?.let { "${it.name} · ₴${moneyLabel(it.price)} / hour" } ?: "No tariffs",
                        options = list.map { it.id to "${it.name} · ₴${moneyLabel(it.price)}" }, onSelect = { tariffId = it }
                    )
                }
            }
            item {
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Column(Modifier.weight(1f)) {
                        FieldLabel("First date")
                        DateField(fromDate) { showDatePicker(context, fromDate) { fromDate = it } }
                    }
                    Column(Modifier.weight(1f)) {
                        FieldLabel("Last date")
                        DateField(toDate) {
                            val min = runCatching { LocalDate.parse(fromDate) }.getOrDefault(today)
                            showDatePicker(context, toDate, min) { toDate = it }
                        }
                    }
                }
                Spacer(Modifier.height(10.dp))
                FieldLabel("Repeat on")
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    RecurringLogic.weekdayLabels.forEachIndexed { index, label ->
                        val day = index + 1
                        val on = day in weekdaySet
                        Surface(
                            onClick = { weekdays = if (on) weekdays - day else (weekdays + day).sorted() },
                            shape = RoundedCornerShape(6.dp), modifier = Modifier.weight(1f).height(36.dp),
                            color = if (on) WorkColors.Blue else Color.White, border = BorderStroke(1.dp, WorkColors.Blue)
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                Text(label, fontSize = 11.sp, fontWeight = FontWeight.Bold, color = if (on) Color.White else WorkColors.Blue)
                            }
                        }
                    }
                }
                Spacer(Modifier.height(10.dp))
                // Same rules as on Spaces: no past times when the series starts today, whole hours for "To".
                val allTimes = timeOptions(hours)
                val startOptions = upcomingTimeOptions(startTimeOptions(allTimes), fromDate).ifEmpty { startTimeOptions(allTimes) }
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Column(Modifier.weight(1f)) {
                        FieldLabel("From")
                        TimePickerField(start, startOptions) { start = it; end = adjustedEnd(allTimes, it, end) }
                    }
                    Column(Modifier.weight(1f)) { FieldLabel("To"); TimePickerField(end, endTimeOptions(allTimes, start)) { end = it } }
                }
                Spacer(Modifier.height(8.dp))
                if (problem != null) Text(problem, color = WorkColors.Red, fontSize = 12.sp)
                else Text("$count dates in the series" + (tariff?.let { " · ≈ ₴${moneyLabel(hourlyEstimate(it.price,start,end))} each" } ?: ""),
                    fontSize = 12.sp, color = WorkColors.Muted)
            }
            item {
                SecondaryButton(if (busy && preview == null) "Checking…" else "Check availability",
                    enabled = problem == null && !busy, onClick = ::check)
                if (message.isNotBlank()) Text(message, color = WorkColors.Red, fontSize = 12.sp, modifier = Modifier.padding(top = 6.dp))
            }
            preview?.let { result ->
                item {
                    val conflicts = result.conflicts.size
                    Text(
                        if (conflicts == 0) "All ${result.occurrences.size} dates are free"
                        else "$conflicts of ${result.occurrences.size} dates are taken — pick another workspace for each or change the settings",
                        fontWeight = FontWeight.Bold, fontSize = 13.sp,
                        color = if (conflicts == 0) WorkColors.DarkGreen else WorkColors.Brown
                    )
                }
                items(result.occurrences, key = { it.date }) { occurrence ->
                    OccurrenceRow(occurrence, chosen[occurrence.date],
                        onChoose = { id -> chosen = if (chosen[occurrence.date] == id) chosen - occurrence.date else chosen + (occurrence.date to id) })
                }
                item {
                    Text("Total: ₴${moneyLabel(result.totalAmount)} ${result.currency} for ${result.occurrences.size} bookings",
                        fontWeight = FontWeight.ExtraBold, color = WorkColors.Ink)
                    Text("Every date becomes a separate booking \"Awaiting payment\". Pay each one in My bookings " +
                        "before its deadline: a paid date stays confirmed even if another date expires.",
                        fontSize = 11.sp, color = WorkColors.Muted)
                }
            }
        }
        val current = preview
        val missing = current?.let { RecurringLogic.unresolved(it, chosen).size } ?: 0
        PrimaryButton(
            text = when {
                current == null -> "Check availability first"
                missing > 0 -> "Choose alternatives for $missing date(s)"
                else -> "Confirm ${current.occurrences.size} bookings"
            },
            enabled = current != null && missing == 0 && !busy && problem == null,
            loading = busy && current != null,
            onClick = {
                busy = true
                message = ""
                scope.launch {
                    try { onCreated(WorkApi.recurringCreate(token, request())) }
                    catch (e: CancellationException) { throw e }
                    catch (e: Exception) {
                        if (e.isUnauthenticated) onError(e) else {
                            message = e.userMessage()
                            // Nothing was created: re-check with fresh data so the client can choose again.
                            if (e is StudioApi.ApiException && e.code == "RECURRING_CONFLICT") {
                                runCatching { WorkApi.recurringPreview(token, request()) }.onSuccess { preview = it }
                            }
                        }
                    } finally { busy = false }
                }
            },
            modifier = Modifier.navigationBarsPadding().padding(18.dp)
        )
    }
}

@Composable
private fun OccurrenceRow(occurrence: RecurringOccurrence, chosenId: String?, onChoose: (String) -> Unit) {
    val ok = occurrence.available
    Surface(color = Color.White, shape = CardShape,
        modifier = Modifier.fillMaxWidth().border(1.dp, if (ok) Color(0xFFBBBBBB) else WorkColors.Brown, CardShape)) {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(displayDate(occurrence.date), fontWeight = FontWeight.Bold, color = WorkColors.Ink, modifier = Modifier.weight(1f))
                if (ok) StatusPill("Free", WorkColors.LightGreen, WorkColors.DarkGreen)
                else StatusPill(if (chosenId != null) "Replaced" else "Taken", WorkColors.LightYellow, WorkColors.Brown)
            }
            Text(occurrence.workspaceName, fontSize = 12.sp, color = WorkColors.Ink)
            if (!ok) {
                Text(unavailableReasonLabel(occurrence.unavailableReason, ""), fontSize = 12.sp, color = WorkColors.Brown)
                if (occurrence.alternatives.isEmpty()) {
                    Text("No other workspace is free at this time. Change the time or remove this weekday.",
                        fontSize = 11.sp, color = WorkColors.Red)
                } else {
                    Text("Free instead:", fontSize = 11.sp, color = WorkColors.Muted)
                    occurrence.alternatives.forEach { alt ->
                        val picked = alt.id == chosenId
                        SecondaryButton((if (picked) "✓ " else "") + "${alt.name} · ${alt.location}",
                            onClick = { onChoose(alt.id) }, color = if (picked) WorkColors.DarkGreen else WorkColors.Blue)
                    }
                }
            }
        }
    }
}

@Composable
private fun FieldLabel(text: String) {
    Text(text, fontWeight = FontWeight.Bold, color = WorkColors.Ink, fontSize = 12.sp, modifier = Modifier.padding(bottom = 4.dp))
}

@Composable
private fun DateField(value: String, onClick: () -> Unit) {
    OutlinedButton(
        onClick = onClick, modifier = Modifier.fillMaxWidth().height(43.dp), shape = RoundedCornerShape(7.dp),
        border = BorderStroke(1.dp, Color(0xFF999999)), colors = ButtonDefaults.outlinedButtonColors(containerColor = Color.White)
    ) { Text(displayDate(value), color = WorkColors.Ink, fontSize = 12.sp, textAlign = TextAlign.Center) }
}

@Composable
private fun Dropdown(value: String, options: List<Pair<String, String>>, onSelect: (String) -> Unit) {
    var expanded by remember { mutableStateOf(false) }
    Box {
        OutlinedButton(
            onClick = { expanded = true }, modifier = Modifier.fillMaxWidth().height(45.dp), shape = RoundedCornerShape(7.dp),
            border = BorderStroke(1.dp, WorkColors.Ink), colors = ButtonDefaults.outlinedButtonColors(containerColor = Color.White)
        ) {
            Text(value, color = WorkColors.Ink, fontSize = 12.sp, modifier = Modifier.weight(1f), textAlign = TextAlign.Start)
            Text("▾", color = WorkColors.Ink)
        }
        DropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
            options.forEach { (id, label) ->
                DropdownMenuItem(text = { Text(label) }, onClick = { onSelect(id); expanded = false })
            }
        }
    }
}
