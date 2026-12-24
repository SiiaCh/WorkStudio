package com.workstudio.mobile

import androidx.compose.foundation.layout.*
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.sp

@Composable
internal fun CalendarPeriodHeader(
    title: String, previousEnabled: Boolean = true, nextEnabled: Boolean = true,
    onPrevious: () -> Unit, onNext: () -> Unit
) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        TextButton(onClick = onPrevious, enabled = previousEnabled,
            modifier = Modifier.semantics { contentDescription = "Previous period" }) {
            Text("‹", fontSize = 20.sp)
        }
        Text(title, Modifier.weight(1f), textAlign = TextAlign.Center,
            fontWeight = FontWeight.ExtraBold, color = WorkColors.Ink)
        TextButton(onClick = onNext, enabled = nextEnabled,
            modifier = Modifier.semantics { contentDescription = "Next period" }) {
            Text("›", fontSize = 20.sp)
        }
    }
}

@Composable
internal fun CalendarWeekdayLabels() {
    Row {
        listOf("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun").forEach { label ->
            Text(label, Modifier.weight(1f), textAlign = TextAlign.Center,
                fontSize = 11.sp, color = WorkColors.Muted)
        }
    }
}
