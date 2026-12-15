package dev.girru.app.link

import java.time.Instant

// PHONE-JOIN-01 (boards PJ1–PJ2): a new computer of the owner's account waits
// for a Yes. `computer.pending` lists them with three numbers and the key (never
// the code); a signed `computer.decide {id, allow, number?, publicKey}` answers.
// The paired computer then runs the same Allow / Not me as its Computers card.
// Allow carries the number the owner picked (board NC2); a wrong one stops it.

/** One computer waiting for the owner's Yes. */
data class ComputerJoinRequest(
    val id: String,
    val label: String,
    val os: String?,
    /** `joined` (signed in with Google) or `add` (asked with the comparison code). */
    val kind: String,
    /** Three numbers (10–99); one is the number the new computer shows. */
    val choices: List<Int>,
    /** Only for a computer that joined: the 12-character check code it shows too; signed back unchanged. */
    val checkCode: String?,
    val publicKey: String,
    val at: Instant?,
) {
    val osName: String?
        get() = when (os?.lowercase()) {
            "macos", "mac", "darwin" -> "macOS"
            "windows", "win32" -> "Windows"
            "linux" -> "Linux"
            else -> null
        }

    val title: String get() = "Open your work on “$label”?"
    val how: String get() = if (kind == JOINED) "Your Google account" else "Asked to join your account"
    /** The check code in groups of four, like the computer shows it. */
    val checkCodeGroups: String? get() = checkCode?.chunked(4)?.joinToString(" ")
    val checkHint: String get() = "Check “$label” shows this same code:"
    val numberHint: String get() = "Pick the number “$label” shows:"

    companion object {
        const val JOINED = "joined"
        const val ADD = "add"
        val DEVICE_ID = Regex("^[a-f0-9-]{36}$")
        val CHECK_CODE = Regex("^[A-Za-z0-9]{12}$")

        /** The `computers` array of a `computer.pending` reply; any broken entry refuses the whole list. */
        fun list(data: Any?): List<ComputerJoinRequest> {
            val items = (data as? Map<*, *>)?.get("computers") as? List<*> ?: throw IllegalArgumentException("bad_format")
            return items.map { item ->
                val m = item as? Map<*, *> ?: throw IllegalArgumentException("bad_format")
                val id = (m["id"] as? String)?.takeIf { DEVICE_ID.matches(it) } ?: throw IllegalArgumentException("bad_format")
                val kind = (m["kind"] as? String)?.takeIf { it == JOINED || it == ADD } ?: throw IllegalArgumentException("bad_format")
                val raw = m["choices"] as? List<*> ?: throw IllegalArgumentException("bad_format")
                val choices = raw.map { n -> ((n as? Long)?.takeIf { it in 10L..99L } ?: throw IllegalArgumentException("bad_format")).toInt() }
                if (choices.size != 3 || choices.toSet().size != 3) throw IllegalArgumentException("bad_format")
                val key = (m["publicKey"] as? String)?.takeIf { it.length in 1..4096 } ?: throw IllegalArgumentException("bad_format")
                // A computer that joined is checked by its code on both screens as well; one that asked to join never has one.
                val check = m["checkCode"]
                if (kind == JOINED) { if (check !is String || !CHECK_CODE.matches(check)) throw IllegalArgumentException("bad_format") }
                else if (check != null) throw IllegalArgumentException("bad_format")
                val label = (m["label"] as? String)?.filter { !it.isISOControl() }?.take(64)?.takeIf { it.isNotBlank() } ?: "A new computer"
                val at = (m["at"] as? String)?.let { runCatching { Instant.parse(it) }.getOrNull() }
                ComputerJoinRequest(id, label, m["os"] as? String, kind, choices, check as? String, key, at)
            }
        }

        fun pendingBody(): String = Json.compact(sortedMapOf<String, Any?>("type" to "computer.pending"))

        /** Allow with the picked number, or Not me (`number` null), for exactly the computer and key that were shown; keys sorted. */
        fun decideBody(r: ComputerJoinRequest, number: Int?): String {
            require(DEVICE_ID.matches(r.id)) { "bad_format" }
            if (number == null) return Json.compact(sortedMapOf<String, Any?>("allow" to false, "id" to r.id, "publicKey" to r.publicKey, "type" to "computer.decide"))
            require(number in r.choices) { "bad_format" }
            val fields = sortedMapOf<String, Any?>("allow" to true, "id" to r.id, "number" to number, "publicKey" to r.publicKey, "type" to "computer.decide")
            if (r.kind == JOINED) fields["checkCode"] = requireNotNull(r.checkCode) { "bad_format" }
            return Json.compact(fields)
        }
    }
}

/** What the sheet shows after an answer (board PJ2). */
sealed class ComputerJoinResult(val headline: String, val detail: String) {
    class Allowed(label: String) : ComputerJoinResult("Allowed", "“$label” is opening your work from your server now. It needs to stay on for about 10 minutes.")
    class Removed(label: String) : ComputerJoinResult("“$label” was removed", "It is cut off and gets nothing. Someone may know your Google password: change it now.")
    object Elsewhere : ComputerJoinResult("Already answered", "It was answered on one of your computers or another phone, or it ended. Nothing more to do.")
    object Changed : ComputerJoinResult("This request changed", "It stopped for safety. Start again on the new computer.")
    object ComputerOff : ComputerJoinResult("Your computer is not on", "Your paired computer answers for the phone. Turn it on and open Girru, or type your recovery key on the new computer.")
    class NumberWrong(label: String) : ComputerJoinResult("“$label” was stopped", "The number did not match, so it was removed and gets nothing. If it was you, start again on that computer.")
    object Paused : ComputerJoinResult("Allowing is paused", "Several computers were stopped just now, so allowing is paused for a while. If someone else has your Google sign-in, change your password.")
    object SecondCheck : ComputerJoinResult("Allow it on your computer", "Your account asks for a second check. Allow the new computer on one of your computers; Not me still works here.")
    object FreshSignIn : ComputerJoinResult("Sign in again on your computer", "To remove a computer that is already in, your account asks for a new Google sign-in. Sign in with Google on your computer, then tap Not me again within 5 minutes.")
    object Cancelled : ComputerJoinResult("Not allowed", "The fingerprint check was cancelled, so nothing was sent.")
    class Failed(detail: String) : ComputerJoinResult("Could not send", detail)

    companion object {
        fun of(reply: CommandReply, request: ComputerJoinRequest, allow: Boolean): ComputerJoinResult = when (reply) {
            is CommandReply.Ok -> if (allow) Allowed(request.label) else Removed(request.label)
            CommandReply.NotDelivered -> ComputerOff
            is CommandReply.Failed -> when (reply.code) {
                "not_pending" -> Elsewhere
                "changed" -> Changed
                "computer_signed_out" -> ComputerOff
                "verification_required" -> SecondCheck
                "number_wrong" -> NumberWrong(request.label)
                "paused" -> Paused
                "fresh_sign_in" -> FreshSignIn
                else -> Failed("Something went wrong on your computer. Try again.")
            }
        }
    }
}
