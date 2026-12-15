package dev.girru.app.screens

import dev.girru.app.push.NoticeLevel
import android.content.Context
import android.content.res.ColorStateList
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Handler
import android.os.Looper
import android.text.Editable
import android.text.TextWatcher
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.HorizontalScrollView
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import dev.girru.app.R
import android.app.AlertDialog
import android.content.Intent
import android.net.Uri
import dev.girru.app.link.CommandReply
import dev.girru.app.link.ComputerJoinRequest
import dev.girru.app.link.ComputerJoinResult
import dev.girru.app.link.PhoneCommands
import dev.girru.app.link.RelaySessionClient

/**
 * The four places after pairing (phone boards): Chat is the computer's own
 * chat page ([chat], the web view); Tasks, Approvals and Team are drawn here
 * from signed commands. Approve and Deny open the confirm screen, which walks
 * the full-view and unlock steps. The terminal button opens the computer's
 * terminal after the fingerprint / screen-lock check (the owner's decision).
 */
class PhoneTabs(
    context: Context,
    private val chat: View,
    private val client: RelaySessionClient,
    private val decide: (approvalId: String, approve: Boolean) -> Unit,
    /** The terminal button: the activity asks for the fingerprint, then opens the page's terminal. */
    private val openTerminal: () -> Unit,
    /** PHONE-JOIN-01: the fingerprint / screen-lock check right before Allow signs (D3). */
    private val confirm: (reason: String, done: (Boolean) -> Unit) -> Unit = { _, done -> done(false) },
    /** PUSH-01: the phone's current Firebase token (null = notifications off or no Firebase in this build). */
    private val pushToken: () -> String? = { null },
) : LinearLayout(context) {
    /** PUSH-01: the token this screen already gave the computer. */
    private var toldPush: String? = null

    enum class Place(val label: String, val icon: Int) {
        CHAT("Chat", R.drawable.ic_place_chat), TASKS("Tasks", R.drawable.ic_place_tasks),
        APPROVALS("Approvals", R.drawable.ic_place_approvals), TEAM("Team", R.drawable.ic_place_team),
    }

    private val main = Handler(Looper.getMainLooper())
    private val p = Palette(context)
    private val content = FrameLayout(context)
    private val screens = HashMap<Place, ScrollView>()
    private val bar = LinearLayout(context)
    private val badge = TextView(context)
    private var place = Place.CHAT
    private var show = "Now"
    private var chip = TeamBoard.ALL
    private var query = ""

    private var running = emptyList<TaskItem>()
    private var waiting = emptyList<TaskItem>()
    private var finished = emptyList<TaskItem>()
    private var schedules = emptyList<ScheduleItem>()
    private var approvals = emptyList<ApprovalCard>()
    /** PHONE-JOIN-01: new computers waiting for the owner's Yes (top of Approvals). */
    private var computers = emptyList<ComputerJoinRequest>()
    /** A computer to open once it is in the list (from a notice). */
    private var openWhenListed: String? = null
    private var sheet: AlertDialog? = null
    private var team = emptyList<TeamMember>()
    private var problem: String? = null
    private var attached = false
    private val tick = object : Runnable {
        override fun run() {
            if (!attached) return
            refresh()
            main.postDelayed(this, if (place == Place.CHAT) 20_000 else 10_000)
        }
    }

    init {
        orientation = VERTICAL
        setBackgroundColor(p.background)
        content.addView(chat, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
        for (pl in listOf(Place.TASKS, Place.APPROVALS, Place.TEAM)) {
            val s = ScrollView(context).apply { isVisible(false); isFillViewport = true }
            screens[pl] = s
            content.addView(s, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
        }
        addView(content, LayoutParams(MATCH_PARENT, 0, 1f))
        buildBar()
        addView(bar, LayoutParams(MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        select(Place.CHAT)
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        attached = true
        main.post(tick)
    }

    override fun onDetachedFromWindow() {
        attached = false
        main.removeCallbacks(tick)
        super.onDetachedFromWindow()
    }

    fun select(target: Place) {
        place = target
        chat.isVisible(target == Place.CHAT)
        screens.forEach { (k, v) -> v.isVisible(k == target) }
        for (i in 0 until bar.childCount) {
            val stack = (bar.getChildAt(i) as ViewGroup).getChildAt(0) as ViewGroup
            val on = Place.entries[i] == target
            (stack.getChildAt(0) as ImageView).imageTintList = ColorStateList.valueOf(if (on) p.accent else p.secondary)
            (stack.getChildAt(1) as TextView).apply { setTextColor(if (on) p.accent else p.secondary); setTypeface(null, if (on) Typeface.BOLD else Typeface.NORMAL) }
        }
        render()
        refresh()
    }

    // ---------- data ----------

    private fun refresh() {
        tellPush()
        // NOTICE-KINDS-01: red first, then amber, then grey (sortedBy keeps the computer's order inside a kind).
        load(PhoneCommands.approvalList(), ApprovalCard::list) { approvals = it.sortedBy { a -> a.level.order } }
        loadComputers()
        when (place) {
            Place.TASKS -> when (show) {
                "Now" -> {
                    load(PhoneCommands.tasksList("running"), TaskItem::list) { running = it }
                    load(PhoneCommands.tasksList("waiting"), TaskItem::list) { waiting = it }
                    load(PhoneCommands.schedulesList(), ScheduleItem::list) { schedules = it }
                }
                "Scheduled" -> load(PhoneCommands.schedulesList(), ScheduleItem::list) { schedules = it }
                else -> load(PhoneCommands.tasksList("finished"), TaskItem::list) { finished = it }
            }
            Place.APPROVALS -> load(PhoneCommands.teamList(), TeamMember::list) { team = it }
            Place.TEAM -> {
                load(PhoneCommands.teamList(), TeamMember::list) { team = it }
                load(PhoneCommands.tasksList("running"), TaskItem::list) { running = it }
            }
            Place.CHAT -> Unit
        }
    }

    private fun tellPush() {
        val token = pushToken()?.takeIf { it != toldPush } ?: return
        val body = try { PhoneCommands.pushSet(token) } catch (e: IllegalArgumentException) { return }
        client.call(client.signer(body), { reply -> if (reply is CommandReply.Ok) main.post { toldPush = token } })
    }

    private fun <T> load(body: String, parse: (Any?) -> T, apply: (T) -> Unit) {
        client.call(client.signer(body), { reply ->
            main.post {
                when (reply) {
                    is CommandReply.Ok -> try { apply(parse(reply.data)); problem = null } catch (e: IllegalArgumentException) { problem = CANNOT_REACH }
                    is CommandReply.Failed -> problem = "Something went wrong on your computer. Try again."
                    CommandReply.NotDelivered -> problem = CANNOT_REACH
                }
                render()
            }
        })
    }

    private fun name(agentId: String?) = team.firstOrNull { it.id == agentId }?.name

    // ---------- PHONE-JOIN-01: a new computer ----------

    /** Quiet on purpose: an older Girru without `computer.pending`, or a signed-out computer, shows no computers. */
    private fun loadComputers() {
        client.call(client.signer(ComputerJoinRequest.pendingBody()), { reply ->
            main.post {
                computers = (reply as? CommandReply.Ok)?.let { runCatching { ComputerJoinRequest.list(it.data) }.getOrNull() } ?: emptyList()
                openWhenListed?.let { id -> computers.firstOrNull { it.id == id }?.let { openWhenListed = null; showComputer(it) } }
                render()
            }
        })
    }

    /** From a `computer.join` notice: Approvals, then that computer's sheet. */
    fun openComputer(id: String) {
        openWhenListed = id
        select(Place.APPROVALS)
    }

    private fun showComputer(r: ComputerJoinRequest) {
        sheet?.dismiss()
        val body = column(pad = 20, bg = p.background) {
            addView(text(r.title, 17f, p.text, bold = true))
            addView(text("Only say Allow if you just signed in there.", 13f, p.secondary).apply { setPadding(0, dp(2), 0, dp(12)) })
            addView(list(listOfNotNull(
                detail("Computer", listOfNotNull(r.label, r.osName).joinToString(" · ")),
                detail("How", r.how),
                r.at?.let { detail("When", java.text.DateFormat.getDateTimeInstance(java.text.DateFormat.MEDIUM, java.text.DateFormat.SHORT).format(java.util.Date.from(it))) },
            )))
            // Board NC2: pick the number the new computer shows; Allow stays off until one is picked.
            var picked: Int? = null
            val allowButton = button("Allow", filled = true) { picked?.let { answer(r, it) } }.apply { isEnabled = false; alpha = 0.45f }
            val numbers = mutableListOf<TextView>()
            r.checkCodeGroups?.let { groups ->
                addView(text(r.checkHint, 13f, p.secondary).apply { setPadding(0, dp(4), 0, dp(6)) })
                addView(text(groups, 18f, p.text, bold = true).apply {
                    typeface = Typeface.MONOSPACE; gravity = Gravity.CENTER; setPadding(0, dp(10), 0, dp(10))
                    background = rounded(p.surface, 10, p.border)
                    contentDescription = "Check code ${r.checkCode}"
                })
            }
            addView(text(r.numberHint, 13f, p.secondary).apply { setPadding(0, dp(4), 0, dp(6)) })
            addView(LinearLayout(context).apply {
                r.choices.forEachIndexed { i, n ->
                    val v = text("$n", 24f, p.text, bold = true).apply {
                        gravity = Gravity.CENTER; setPadding(0, dp(12), 0, dp(12))
                        background = rounded(p.surface, 12, p.border)
                        contentDescription = "Number $n"
                        isClickable = true
                        setOnClickListener {
                            picked = n
                            numbers.forEach { o -> o.isSelected = o === this; o.background = rounded(p.surface, 12, if (o === this) p.accent else p.border); o.setTextColor(if (o === this) p.accent else p.text) }
                            allowButton.isEnabled = true; allowButton.alpha = 1f
                        }
                    }
                    numbers += v
                    addView(v, LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { if (i > 0) marginStart = dp(10) })
                }
            })
            addView(text("A wrong number stops it. Nothing is sent.", 12f, p.secondary).apply { setPadding(0, dp(6), 0, 0) })
            addView(LinearLayout(context).apply {
                setPadding(0, dp(14), 0, dp(6))
                addView(button("Not me", filled = false) { answer(r, null) }.apply { setTextColor(0xFFD7263D.toInt()) }, LayoutParams(0, dp(48), 1f).apply { marginEnd = dp(10) })
                addView(allowButton, LayoutParams(0, dp(48), 1f))
            })
            addView(text("Allow asks for your fingerprint or screen lock first", 12f, p.secondary).apply { gravity = Gravity.CENTER })
        }
        sheet = AlertDialog.Builder(context).setView(ScrollView(context).apply { addView(body) }).create().also { it.show() }
    }

    private fun detail(name: String, value: String) = LinearLayout(context).apply {
        addView(text(name, 14f, p.secondary), LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        addView(text(value, 14f, p.text, bold = true).apply { maxLines = 1 })
    }

    /** Allow (a picked number) asks the fingerprint first; Not me (null) only removes, so the app lock is enough. */
    private fun answer(r: ComputerJoinRequest, number: Int?) {
        val allow = number != null
        val send = {
            showResultPending(r)
            client.call(client.signer(ComputerJoinRequest.decideBody(r, number)), { reply ->
                main.post { showResult(r, ComputerJoinResult.of(reply, r, allow)); loadComputers() }
            })
        }
        if (!allow) { send(); return }
        confirm("Allow “${r.label}” to open your work") { ok -> main.post { if (ok) send() else showResult(r, ComputerJoinResult.Cancelled) } }
    }

    private fun showResultPending(r: ComputerJoinRequest) {
        sheet?.dismiss()
        sheet = AlertDialog.Builder(context).setView(column(pad = 20, bg = p.background) {
            addView(text("Allowing “${r.label}”…", 17f, p.text, bold = true))
            addView(text("Telling your computer. This takes a few seconds.", 14f, p.secondary).apply { setPadding(0, dp(6), 0, 0) })
        }).setCancelable(false).create().also { it.show() }
    }

    private fun showResult(r: ComputerJoinRequest, result: ComputerJoinResult) {
        sheet?.dismiss()
        val tint = when (result) {
            is ComputerJoinResult.Allowed -> p.done
            is ComputerJoinResult.Removed -> 0xFFD7263D.toInt()
            ComputerJoinResult.ComputerOff, ComputerJoinResult.FreshSignIn -> p.waiting
            else -> p.secondary
        }
        val body = column(pad = 20, bg = p.background) {
            gravity = Gravity.CENTER_HORIZONTAL
            addView(text(result.headline, 17f, tint, bold = true).apply { gravity = Gravity.CENTER })
            addView(text(result.detail, 14f, p.secondary).apply { gravity = Gravity.CENTER; setPadding(0, dp(8), 0, dp(14)) })
            when (result) {
                is ComputerJoinResult.Removed -> addView(button("Change Google password", filled = true) {
                    context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://myaccount.google.com/signinoptions/password")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                }, LayoutParams(MATCH_PARENT, dp(48)))
                ComputerJoinResult.ComputerOff, ComputerJoinResult.FreshSignIn, ComputerJoinResult.Cancelled -> addView(button("Try again", filled = true) { showComputer(r) }, LayoutParams(MATCH_PARENT, dp(48)))
                else -> Unit
            }
            addView(button("Done", filled = false) { sheet?.dismiss() }, LayoutParams(MATCH_PARENT, dp(48)).apply { topMargin = dp(8) })
        }
        sheet = AlertDialog.Builder(context).setView(body).create().also { it.show() }
    }

    // ---------- drawing ----------

    private fun render() {
        badge.text = (approvals.size + computers.size).toString()
        badge.isVisible(approvals.isNotEmpty() || computers.isNotEmpty())
        when (place) {
            Place.TASKS -> screens[Place.TASKS]!!.fill(tasks())
            Place.APPROVALS -> screens[Place.APPROVALS]!!.fill(approvalsScreen())
            Place.TEAM -> screens[Place.TEAM]!!.fill(teamScreen())
            Place.CHAT -> Unit
        }
    }

    private fun tasks(): View = column {
        addView(titleRow("Tasks", action = iconButton("New task") { select(Place.CHAT) }, extra = terminalButton()))
        addView(segments(listOf("Now", "Scheduled", "Done"), show) { show = it; render(); refresh() })
        problemLine(this)
        when (show) {
            "Now" -> {
                if (waiting.isEmpty() && running.isEmpty() && schedules.isEmpty()) addView(empty("Nothing is running now", "Ask an agent in Chat and its work shows here.", null))
                if (waiting.isNotEmpty()) {
                    addView(label("Waiting for you", p.waiting))
                    waiting.forEach { t -> addView(card(p.waitingCard, p.waitingBorder) { addView(row(t.agentId ?: "girru", t.title, t.subtitle, chevron = true)) }.also { it.setOnClickListener { select(Place.APPROVALS) } }) }
                }
                if (running.isNotEmpty()) {
                    addView(label("Running", p.secondary))
                    addView(list(running.map { row(it.agentId ?: "girru", it.title, it.subtitle) }))
                }
                schedules.firstOrNull { it.enabled }?.let {
                    addView(label("Next scheduled", p.secondary))
                    addView(list(listOf(row(null, it.title, it.whenText))))
                }
            }
            "Scheduled" -> if (schedules.isEmpty()) addView(empty("Nothing is scheduled", "Ask an agent in Chat to do something every day or week.", null))
                else addView(list(schedules.map { row(null, it.title, if (it.enabled) it.whenText else "Paused · ${it.whenText}") }))
            else -> if (finished.isEmpty()) addView(empty("No finished tasks yet", null, null)) else addView(list(finished.map { row(it.agentId ?: "girru", it.title, it.subtitle) }))
        }
    }

    private fun approvalsScreen(): View = column {
        addView(titleRow("Approvals"))
        problemLine(this)
        computers.forEach { r ->
            addView(card(p.waitingCard, p.waitingBorder) {
                addView(row(null, "“${r.label}” wants to open your work", "Careful · ${r.how}", chevron = true))
                setOnClickListener { showComputer(r) }
                contentDescription = "${r.label} wants to open your work. Opens Allow or Not me."
            })
        }
        if (approvals.isEmpty() && computers.isEmpty()) {
            addView(empty("Nothing is waiting for you", "When an agent needs your OK, it shows here and your phone tells you.", "See what the team is doing" to { select(Place.TEAM) }))
        }
        approvals.forEachIndexed { i, a ->
            val (bg, edge, tint) = kind(a.level)
            if (i == 0) addView(card(bg, edge) {
                addView(row(a.agentId ?: "agent", a.title(name(a.agentId)), a.level.word, status = null).also { r -> ((r.getChildAt(1) as LinearLayout).getChildAt(1) as TextView).apply { setTextColor(tint); setTypeface(null, Typeface.BOLD) } })
                if (a.level == NoticeLevel.FINAL) addView(text("This has no way back. Look at it before you say yes.", 13f, p.secondary))
                if (a.lines.isNotEmpty()) addView(column(pad = 12, bg = p.quote, radius = 12) {
                    a.lines.forEach { (k, v) -> addView(text(if (k.isEmpty()) v else "$k   $v", 14f, p.text)) }
                }.also { (it.layoutParams as? ViewGroup.MarginLayoutParams)?.topMargin = dp(12) })
                if (a.needsFullView) addView(text("Approve opens the full request first.", 13f, p.secondary))
                addView(LinearLayout(context).apply {
                    setPadding(0, dp(14), 0, 0)
                    addView(button("Deny", filled = false) { decide(a.id, false) }, LayoutParams(0, dp(48), 1f).apply { marginEnd = dp(10) })
                    addView(button(if (a.level == NoticeLevel.FINAL) "Delete" else "Approve", filled = true) { decide(a.id, true) }.apply {
                        if (a.level == NoticeLevel.FINAL) background = rounded(p.noWayBack, 12, null)
                    }, LayoutParams(0, dp(48), 1f))
                })
            }) else addView(card(bg, edge) { addView(row(a.agentId ?: "agent", a.title(name(a.agentId)), "${a.level.word} · Tap Approve or Deny after the first one", chevron = false)) })
        }
    }

    // The search field and its screen stay; only the chips and the list are drawn again, so typing keeps the keyboard.
    private val search: EditText by lazy {
        EditText(context).apply {
            hint = "Search by name or job"
            textSize = 15f
            setTextColor(p.text)
            setHintTextColor(p.secondary)
            background = rounded(p.surface, 12, p.border)
            setPadding(dp(12), 0, dp(12), 0)
            isSingleLine = true
            addTextChangedListener(object : TextWatcher {
                override fun afterTextChanged(s: Editable?) { query = s?.toString() ?: ""; drawTeam() }
                override fun beforeTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) = Unit
                override fun onTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) = Unit
            })
        }
    }
    private val chipRow by lazy { LinearLayout(context) }
    private val teamList by lazy { LinearLayout(context).apply { orientation = VERTICAL } }
    private val teamRoot: LinearLayout by lazy {
        column {
            addView(titleRow("Team"))
            addView(search, LayoutParams(MATCH_PARENT, dp(40)).apply { bottomMargin = dp(10) })
            addView(HorizontalScrollView(context).apply { isHorizontalScrollBarEnabled = false; addView(chipRow) },
                LayoutParams(MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = dp(12) })
            addView(teamList)
        }
    }

    private fun teamScreen(): View {
        drawTeam()
        return teamRoot
    }

    private fun drawTeam() {
        val board = TeamBoard.members(team, running, approvals)
        chipRow.removeAllViews()
        TeamBoard.chips(board).forEach { c ->
            chipRow.addView(button(c, filled = c == chip, pill = true) { chip = c; drawTeam() }, LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(34)).apply { marginEnd = dp(8) })
        }
        teamList.removeAllViews()
        problemLine(teamList)
        val shown = TeamBoard.filter(board, chip, query)
        if (shown.isEmpty()) teamList.addView(empty(if (query.isEmpty()) "No agents here" else "No one matches", null, null))
        else teamList.addView(list(shown.map { m ->
            row(m.id, m.name, m.subtitle, status = when (m.status) {
                TeamMember.Status.WORKING -> "Working" to p.accent
                TeamMember.Status.NEEDS_YOU -> "Needs you" to p.waiting
                TeamMember.Status.FREE -> "Free" to p.secondary
            }).also { it.setOnClickListener { select(Place.CHAT) } }
        }))
    }

    // ---------- pieces ----------

    private fun buildBar() {
        bar.orientation = HORIZONTAL
        bar.setBackgroundColor(p.card)
        bar.setPadding(0, dp(6), 0, dp(10))
        Place.entries.forEach { pl ->
            val item = FrameLayout(context)
            // select() reads the icon and the label back from this stack (index 0 of the item).
            val stack = LinearLayout(context).apply { orientation = VERTICAL; gravity = Gravity.CENTER_HORIZONTAL }
            stack.addView(ImageView(context).apply { setImageResource(pl.icon) }, LayoutParams(dp(24), dp(24)))
            stack.addView(text(pl.label, 11f, p.secondary).apply { gravity = Gravity.CENTER })
            item.addView(stack, FrameLayout.LayoutParams(MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
            if (pl == Place.APPROVALS) {
                badge.apply { textSize = 11f; setTextColor(Color.WHITE); setTypeface(null, Typeface.BOLD); gravity = Gravity.CENTER; background = rounded(p.waiting, 9); minWidth = dp(18); setPadding(dp(4), 0, dp(4), 0) }
                item.addView(badge, FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(18), Gravity.TOP or Gravity.CENTER_HORIZONTAL).apply { leftMargin = dp(22) })
            }
            item.contentDescription = pl.label
            item.setOnClickListener { select(pl) }
            bar.addView(item, LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        }
    }

    private fun column(pad: Int = 16, bg: Int? = null, radius: Int = 0, body: LinearLayout.() -> Unit): LinearLayout =
        LinearLayout(context).apply {
            orientation = VERTICAL
            setPadding(dp(pad), dp(if (bg == null) 8 else pad), dp(pad), dp(pad))
            if (bg != null) background = rounded(bg, radius)
            layoutParams = LayoutParams(MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
            body()
        }

    private fun ScrollView.fill(v: View) {
        if (childCount == 1 && getChildAt(0) === v) return
        removeAllViews()
        (v.parent as? ViewGroup)?.removeView(v)
        addView(v)
    }

    private fun titleRow(title: String, action: View? = null, extra: View? = null) = LinearLayout(context).apply {
        gravity = Gravity.CENTER_VERTICAL
        setPadding(dp(2), dp(12), 0, dp(10))
        addView(text(title, 30f, p.text, bold = true), LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        extra?.let { addView(it, LayoutParams(dp(44), dp(44)).apply { marginEnd = dp(6) }) }
        action?.let { addView(it, LayoutParams(dp(44), dp(44))) }
    }

    private fun terminalButton() = ImageView(context).apply {
        setImageResource(R.drawable.ic_terminal)
        imageTintList = ColorStateList.valueOf(p.secondary)
        scaleType = ImageView.ScaleType.CENTER
        contentDescription = "Terminal"
        setOnClickListener { openTerminal() }
    }

    private fun iconButton(label: String, onClick: () -> Unit) = TextView(context).apply {
        text = "+"; textSize = 24f; gravity = Gravity.CENTER; setTextColor(Color.WHITE)
        background = rounded(p.accent, 12); contentDescription = label
        setOnClickListener { onClick() }
    }

    private fun segments(options: List<String>, selected: String, pick: (String) -> Unit) = LinearLayout(context).apply {
        background = rounded(p.segment, 10)
        setPadding(dp(3), dp(3), dp(3), dp(3))
        options.forEach { o ->
            addView(TextView(context).apply {
                text = o; textSize = 14f; gravity = Gravity.CENTER
                setTextColor(p.text); setTypeface(null, if (o == selected) Typeface.BOLD else Typeface.NORMAL)
                if (o == selected) background = rounded(p.surface, 8)
                setOnClickListener { pick(o) }
            }, LayoutParams(0, dp(34), 1f))
        }
        layoutParams = LayoutParams(MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = dp(14) }
    }

    private fun label(t: String, color: Int) = text(t, 12f, color, bold = true).apply { setPadding(dp(4), dp(10), 0, dp(6)) }

    private fun card(bg: Int, border: Int, body: LinearLayout.() -> Unit) = LinearLayout(context).apply {
        orientation = VERTICAL
        background = rounded(bg, 16, border)
        setPadding(dp(14), dp(12), dp(14), dp(12))
        layoutParams = LayoutParams(MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = dp(10) }
        body()
    }

    private fun list(rows: List<View>) = LinearLayout(context).apply {
        orientation = VERTICAL
        background = rounded(p.card, 14, p.border)
        rows.forEachIndexed { i, r ->
            r.setPadding(dp(14), dp(12), dp(14), dp(12))
            addView(r)
            if (i < rows.size - 1) addView(View(context).apply { setBackgroundColor(p.divider) }, LayoutParams(MATCH_PARENT, dp(1)))
        }
        layoutParams = LayoutParams(MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = dp(10) }
    }

    private fun row(agentId: String?, title: String, subtitle: String?, chevron: Boolean = false, status: Pair<String, Int>? = null) = LinearLayout(context).apply {
        gravity = Gravity.CENTER_VERTICAL
        addView(avatar(agentId), LayoutParams(dp(36), dp(36)).apply { marginEnd = dp(12) })
        addView(LinearLayout(context).apply {
            orientation = VERTICAL
            addView(text(title, 15f, p.text, bold = true).apply { maxLines = 2 })
            subtitle?.let { addView(text(it, 13f, p.secondary).apply { maxLines = 1 }) }
        }, LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        status?.let { (t, c) -> addView(text(t, 12f, c, bold = true)) }
        if (chevron) addView(text("›", 18f, p.secondary))
    }

    private fun avatar(agentId: String?): View = if (agentId == null) {
        TextView(context).apply { text = "▦"; gravity = Gravity.CENTER; setTextColor(p.accent); background = rounded(p.quote, 10) }
    } else {
        ImageView(context).apply {
            setImageResource(R.drawable.ic_agent)
            background = GradientDrawable().apply { shape = GradientDrawable.OVAL; setColor(p.avatar(agentId)) }
            clipToOutline = true
            contentDescription = null
            importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
        }
    }

    private fun empty(title: String, detail: String?, action: Pair<String, () -> Unit>?) = LinearLayout(context).apply {
        orientation = VERTICAL
        gravity = Gravity.CENTER_HORIZONTAL
        setPadding(dp(24), dp(80), dp(24), 0)
        addView(TextView(context).apply { text = "✓"; textSize = 28f; gravity = Gravity.CENTER; setTextColor(p.done); background = GradientDrawable().apply { shape = GradientDrawable.OVAL; setColor(p.doneSoft) } }, LayoutParams(dp(64), dp(64)).apply { bottomMargin = dp(14) })
        addView(text(title, 17f, p.text, bold = true).apply { gravity = Gravity.CENTER })
        detail?.let { addView(text(it, 15f, p.secondary).apply { gravity = Gravity.CENTER; setPadding(0, dp(8), 0, 0) }) }
        action?.let { (t, run) -> addView(text(t, 15f, p.accent).apply { setPadding(0, dp(12), 0, 0); setOnClickListener { run() } }) }
    }

    private fun button(t: String, filled: Boolean, pill: Boolean = false, onClick: () -> Unit) = Button(context).apply {
        text = t; isAllCaps = false; textSize = if (pill) 14f else 16f
        setTypeface(null, Typeface.BOLD)
        setTextColor(if (filled) Color.WHITE else p.text)
        background = rounded(if (filled) p.accent else p.surface, if (pill) 17 else 12, if (filled) null else p.border)
        stateListAnimator = null
        minHeight = 0; minimumHeight = 0
        setPadding(dp(14), 0, dp(14), 0)
        setOnClickListener { onClick() }
    }

    /** NOTICE-KINDS-01: card, border and word colour per kind. */
    private fun kind(level: NoticeLevel): Triple<Int, Int, Int> = when (level) {
        NoticeLevel.FINAL -> Triple(p.noWayBackCard, p.noWayBackBorder, p.noWayBack)
        NoticeLevel.CAREFUL -> Triple(p.waitingCard, p.waitingBorder, p.waiting)
        NoticeLevel.ASK -> Triple(p.card, p.border, p.secondary)
    }

    private fun problemLine(parent: LinearLayout) {
        problem?.let { parent.addView(text(it, 13f, p.secondary).apply { setPadding(dp(4), 0, 0, dp(8)) }) }
    }

    private fun text(t: String, size: Float, color: Int, bold: Boolean = false) = TextView(context).apply {
        text = t; textSize = size; setTextColor(color); if (bold) setTypeface(null, Typeface.BOLD)
    }

    private fun rounded(color: Int, radiusDp: Int, stroke: Int? = null) = GradientDrawable().apply {
        setColor(color); cornerRadius = dp(radiusDp).toFloat(); stroke?.let { setStroke(dp(1), it) }
    }

    private fun dp(v: Int) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), resources.displayMetrics).toInt()

    private fun View.isVisible(on: Boolean) { visibility = if (on) View.VISIBLE else View.GONE }

    /** Colours from the phone boards, light and dark (ApprovalsDark). */
    private class Palette(context: Context) {
        private val dark = (context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
        private fun c(light: Int, dark: Int) = if (this.dark) dark else light
        val accent = c(0xFF0053FD.toInt(), 0xFF4A84FE.toInt())
        val text = c(0xFF252528.toInt(), 0xFFD9E0E6.toInt())
        val secondary = c(0xFF525255.toInt(), 0xFFAEB4B9.toInt())
        val background = c(0xFFF8F9FE.toInt(), 0xFF0D1015.toInt())
        val surface = c(0xFFFFFFFF.toInt(), 0xFF141A24.toInt())
        val card = c(0xFFFDFDFD.toInt(), 0xFF0E0F12.toInt())
        val border = c(0xFFD5DFF4.toInt(), 0xFF1D2636.toInt())
        val divider = c(0xFFE8EDF8.toInt(), 0xFF1D2636.toInt())
        val quote = c(0xFFF3F7FF.toInt(), 0xFF141A24.toInt())
        val segment = c(0xFFE1E7F7.toInt(), 0xFF141A24.toInt())
        val waiting = c(0xFFA15C00.toInt(), 0xFFE0A040.toInt())
        val waitingCard = c(0xFFFFFAF3.toInt(), 0xFF1E1709.toInt())
        val waitingBorder = c(0xFFE8C9A0.toInt(), 0xFF5A4214.toInt())
        val done = c(0xFF0E7A43.toInt(), 0xFF4CC38A.toInt())
        val doneSoft = c(0xFFE7F0E9.toInt(), 0xFF12271B.toInt())
        /** NOTICE-KINDS-01 (board P53): cannot be undone. */
        val noWayBack = c(0xFFC62828.toInt(), 0xFFFF7A7A.toInt())
        val noWayBackCard = c(0xFFFFF5F5.toInt(), 0xFF22110F.toInt())
        val noWayBackBorder = c(0xFFF2C2C2.toInt(), 0xFF5C2326.toInt())
        private val avatars = intArrayOf(0xFF0053FD.toInt(), 0xFFC2410C.toInt(), 0xFF0D757F.toInt(), 0xFF7C3AED.toInt(), 0xFFB4235A.toInt(), 0xFF15803D.toInt())
        fun avatar(id: String) = avatars[(id.fold(7) { h, ch -> h * 31 + ch.code } and 0x7FFFFFFF) % avatars.size]
    }

    private companion object {
        const val MATCH_PARENT = ViewGroup.LayoutParams.MATCH_PARENT
        const val CANNOT_REACH = "Cannot reach your computer. Is Girru open there?"
    }
}
