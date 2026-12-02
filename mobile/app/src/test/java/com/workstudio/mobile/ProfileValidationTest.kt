package com.workstudio.mobile

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

/** Profile form (design review, Sprint 3): name required, phone optional but well-formed. */
class ProfileValidationTest {
    @Test
    fun validProfiles() {
        assertNull(ProfileValidation.message("Nikita Pshenychnyi", ""))
        assertNull(ProfileValidation.message("Nikita", "+380 67 123 45 67"))
        assertNull(ProfileValidation.message("Nikita", "(067) 123-45-67"))
    }

    @Test
    fun invalidProfiles() {
        assertEquals("Enter your name.", ProfileValidation.message("  ", ""))
        assertNotNull(ProfileValidation.message("Nikita", "abc"))
        assertNotNull(ProfileValidation.message("Nikita", "12"))
        assertNotNull(ProfileValidation.message("x".repeat(101), ""))
    }

    @Test
    fun initials() {
        assertEquals("NP", ProfileValidation.initials("Nikita Pshenychnyi"))
        assertEquals("N", ProfileValidation.initials("nikita"))
        assertEquals("?", ProfileValidation.initials(""))
    }
}
