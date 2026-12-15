package dev.girru.app.push

/**
 * NOTICE-KINDS-01 (phone board P53): how much care a request needs, decided on the computer.
 * Grey for a question, amber for careful, red for what cannot be undone. Missing or unknown = careful.
 */
enum class NoticeLevel(val wire: String, val word: String) {
    ASK("ask", "Asks you"),
    CAREFUL("careful", "Careful"),
    FINAL("final", "Cannot be undone");

    /** Red first, then amber, then grey. */
    val order: Int get() = when (this) { FINAL -> 0; CAREFUL -> 1; ASK -> 2 }

    companion object {
        fun from(raw: Any?): NoticeLevel = entries.firstOrNull { it.wire == raw } ?: CAREFUL
    }
}
