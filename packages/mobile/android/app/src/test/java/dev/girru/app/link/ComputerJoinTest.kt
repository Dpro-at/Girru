package dev.girru.app.link

import dev.girru.app.push.PushNotice
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/** PHONE-JOIN-01 (boards PJ1–PJ2): allow a new computer from the phone. */
class ComputerJoinTest {
    private val id = "3f2a1b4c-5d6e-4f70-8a9b-0c1d2e3f4a5b"
    private val joined = mapOf("id" to id, "label" to "MacBook Air", "os" to "macos", "kind" to "joined", "choices" to listOf(27L, 64L, 81L), "checkCode" to "ABCD1234EFGH", "publicKey" to "key-1", "at" to "2026-12-05T09:40:00.000Z", "expiresAt" to null)

    @Test
    fun listsBothKindsWithThreeNumbersAndKey() {
        val list = ComputerJoinRequest.list(mapOf("computers" to listOf(joined, mapOf("id" to "9f2a1b4c-5d6e-4f70-8a9b-0c1d2e3f4a5b", "label" to "Office\u0007PC", "kind" to "add", "choices" to listOf(12L, 45L, 90L), "publicKey" to "key-2"))))
        assertEquals(listOf("joined", "add"), list.map { it.kind })
        assertEquals(listOf(27, 64, 81), list[0].choices)
        assertEquals(listOf(12, 45, 90), list[1].choices)
        assertEquals("ABCD 1234 EFGH", list[0].checkCodeGroups)
        assertNull(list[1].checkCode)
        assertEquals("macOS", list[0].osName)
        assertNotNull(list[0].at)
        assertEquals("OfficePC", list[1].label)
    }

    @Test
    fun refusesBrokenEntries() {
        for (bad in listOf(joined + ("id" to "x"), joined + ("kind" to "other"), joined - "choices", joined + ("choices" to listOf(11L, 22L)), joined + ("choices" to listOf(11L, 22L, 100L)), joined + ("choices" to listOf(11L, 11L, 33L)), joined + ("choices" to listOf(true, 22L, 33L)), joined - "publicKey", joined - "checkCode", joined + ("checkCode" to "short"), joined + ("kind" to "add"))) {
            try { ComputerJoinRequest.list(mapOf("computers" to listOf(bad))); fail("accepted $bad") } catch (e: IllegalArgumentException) { /* expected */ }
        }
    }

    @Test
    fun allowSignsThePickedNumberAndShownKey() {
        val r = ComputerJoinRequest.list(mapOf("computers" to listOf(joined)))[0]
        assertEquals("""{"type":"computer.pending"}""", ComputerJoinRequest.pendingBody())
        assertEquals("""{"allow":true,"checkCode":"ABCD1234EFGH","id":"$id","number":64,"publicKey":"key-1","type":"computer.decide"}""", ComputerJoinRequest.decideBody(r, 64))
        assertEquals("""{"allow":false,"id":"$id","publicKey":"key-1","type":"computer.decide"}""", ComputerJoinRequest.decideBody(r, null))
        try { ComputerJoinRequest.decideBody(r, 50); fail("a number that was not shown") } catch (e: IllegalArgumentException) { /* expected */ }
    }

    @Test
    fun resultsFollowTheComputersAnswer() {
        val r = ComputerJoinRequest.list(mapOf("computers" to listOf(joined)))[0]
        assertTrue(ComputerJoinResult.of(CommandReply.Ok(null), r, true) is ComputerJoinResult.Allowed)
        assertTrue(ComputerJoinResult.of(CommandReply.Ok(null), r, false) is ComputerJoinResult.Removed)
        assertEquals(ComputerJoinResult.Elsewhere, ComputerJoinResult.of(CommandReply.Failed("not_pending"), r, true))
        assertEquals(ComputerJoinResult.Changed, ComputerJoinResult.of(CommandReply.Failed("changed"), r, true))
        assertEquals(ComputerJoinResult.ComputerOff, ComputerJoinResult.of(CommandReply.Failed("computer_signed_out"), r, true))
        assertEquals(ComputerJoinResult.ComputerOff, ComputerJoinResult.of(CommandReply.NotDelivered, r, true))
        assertTrue(ComputerJoinResult.of(CommandReply.Failed("number_wrong"), r, true) is ComputerJoinResult.NumberWrong)
        assertEquals(ComputerJoinResult.Paused, ComputerJoinResult.of(CommandReply.Failed("paused"), r, true))
        assertEquals(ComputerJoinResult.SecondCheck, ComputerJoinResult.of(CommandReply.Failed("verification_required"), r, true))
    }

    @Test
    fun computerJoinNoticeNeedsADeviceIdAndIsNotAnApproval() {
        val n = PushNotice.from(mapOf("kind" to "computer.join", "title" to "A new computer wants to open your work", "body" to "Was it you?", "approvalId" to id))!!
        assertEquals(id, n.computerId)
        assertFalse(n.kind.isApproval)
        assertNull(PushNotice.from(mapOf("kind" to "computer.join", "title" to "t", "approvalId" to "approval-1")))
        assertNull(PushNotice.from(mapOf("kind" to "computer.join", "title" to "t")))
    }
}
