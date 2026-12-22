// The phone demo's "computer": answers the page's own requests from the sample company in
// story.cjs, inside the page. Nothing is sent anywhere and nothing is saved; opening the demo
// again starts it from the beginning. Installed only when the app sets `girruShell.demo`.
(function (root) {
  const MIN = 60_000, DAY = 1440 * MIN;
  const json = (status, body) => ({ status, body });
  const missing = () => json(404, { code: 'not_found' });
  const iso = ms => new Date(ms).toISOString();
  const clone = x => JSON.parse(JSON.stringify(x));

  /** One demo visit. `faces` maps a face name to its pictures (`still` and the layers, base64 WebP); `lang` is 'en' or 'de'. */
  function createDemo(story, { lang = 'en', faces = {}, now = () => Date.now(), wordMs = 45, thinkMs = 700 } = {}) {
    const say = pair => (Array.isArray(pair) ? pair[lang === 'de' ? 1 : 0] : pair);
    const began = now();
    const at = minutes => iso(began - minutes * MIN);
    const day = days => { const d = new Date(began + days * DAY); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    let serial = 0;
    const next = kind => `demo-${kind}-${String(++serial).padStart(6, '0')}`;

    // ---- people ----
    const owner = { id: 'demo-owner', email: 'demo@example.invalid', username: 'demo', role: 'owner', full_name: 'Demo' };
    const agents = story.agents.map(a => ({ id: a.id, version: 1, name: a.name, role: a.role, department: a.department, description: say(a.about), isPrimary: a.role === 'main',
      reportsTo: null, subAgentOf: null, manager: a.role === 'main' ? null : 'maya', placed: a.role === 'main' ? 'main' : 'auto', faceName: a.face, motion: a.motion }));
    const agentView = ({ faceName, motion, ...a }) => a;
    const main = agents.find(a => a.isPrimary);
    const nameOf = id => agents.find(a => a.id === id)?.name ?? id;
    const faceVersion = '1700000000000-00000001';

    // ---- requests that wait for the owner ----
    const params = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, say(v)]));
    const approvals = story.approvals.map((a, i) => ({ ...a, params: params(a.params), hash: String(i + 1).repeat(64), status: 'pending', decidedAt: null }));
    const approvalRow = a => ({ id: a.id, sessionId: a.chat, status: a.status, agentId: a.agent, toolName: a.tool, category: a.category, paramsPreview: a.params, truncated: false,
      requestedAt: at(a.ago), expiresAt: iso(began + DAY), decidedAt: a.decidedAt, executedAt: a.status === 'executed' ? a.decidedAt : null, resultPreview: null, error: null });

    // ---- chats ----
    const call = a => ({ id: `call-${a.key}`, name: a.tool, input: JSON.stringify(a.params), approvalId: a.id });
    const chats = new Map();
    for (const c of story.chats) {
      const messages = c.messages.map(m => {
        const wait = approvals.find(a => a.key === m.approval);
        const text = say(m.text), mine = m.from === 'you';
        return { id: next('message'), role: mine ? 'user' : 'assistant', content: text, parts: mine ? null : [...(wait ? [{ kind: 'tools', step: 1, calls: [call(wait)] }] : []), { kind: 'text', text }],
          status: 'complete', runId: null, durationMs: mine ? null : 2400, createdAt: at(m.ago), ...(mine ? {} : { agentId: m.from }) };
      });
      chats.set(c.id, { id: c.id, title: say(c.title), agentId: c.agent, projectId: c.project ?? null, pinned: c.pinned === true, createdAt: messages[0].createdAt, updatedAt: messages.at(-1).createdAt, messages });
    }
    const project = { id: 'demo-project', name: say(story.project), slug: 'bakery-website', folder: null, repoUrl: null, description: '', departments: [], readers: [] };
    const waitingIn = id => approvals.filter(a => a.chat === id && a.status === 'pending').length;
    const runs = new Map();
    const activeRun = id => [...runs.values()].find(r => r.chat === id && !r.done);
    const plain = text => text.replace(/[*_>#`|]/g, '').replace(/\s+/g, ' ').trim();
    const chatView = c => ({ id: c.id, title: c.title, agentId: c.agentId, projectId: c.projectId, pinned: c.pinned, preview: plain(c.messages.at(-1)?.content ?? '').slice(0, 140), createdAt: c.createdAt, updatedAt: c.updatedAt,
      ...(c.archived ? { archived: true } : {}), ...(activeRun(c.id) ? { running: true } : {}), ...(waitingIn(c.id) ? { waiting: waitingIn(c.id) } : {}) });
    const chatList = () => [...chats.values()].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt)).map(chatView);
    let last = story.chats[0].id;
    let sidebar = { order: ['scheduled', 'running', 'pinned', 'projects', 'other', 'meetings', 'archived'], hidden: ['running', 'archived'], folded: [] };
    let panel = { order: ['places', 'place', 'team', 'results', 'mcp', 'memory', 'rules'], folded: [], hidden: [], diff: 'unified' };
    let chart = { view: 'list', mode: 'reports', lines: 'elbow', zoom: 1, folded: [] };
    let prefs = { pinned: ['maya'], hidden: [] };

    /** An agent writes `text` word by word into `chat`, like a real reply. */
    function reply(chat, agentId, text, runId = next('run')) {
      const run = { id: runId, chat: chat.id, agentId, events: [], done: false, stopped: false, wake: new Set() };
      runs.set(run.id, run);
      const words = text.match(/\S+\s*/g) ?? [text];
      const started = now();
      const emit = event => { run.events.push({ seq: run.events.length + 1, ...event }); for (const w of run.wake) w(); run.wake.clear(); };
      let written = '';
      const step = () => {
        if (!run.stopped && words.length) { const w = words.splice(0, 2).join(''); written += w; emit({ type: 'text', content: w }); setTimeout(step, wordMs); return; }
        const status = run.stopped ? 'stopped' : 'complete', ms = now() - started;
        chat.messages.push({ id: next('message'), role: 'assistant', content: written, parts: [{ kind: 'text', text: written }], status, runId: run.id, durationMs: ms, createdAt: iso(now()), agentId });
        chat.updatedAt = iso(now());
        run.done = true;
        emit({ type: 'end', status, ms });
      };
      setTimeout(step, thinkMs);
      return run;
    }
    function events(run, after) {
      const encoder = new TextEncoder();
      let i = after, closed = false;
      return new ReadableStream({
        async pull(c) {
          while (!closed && i >= run.events.length) {
            if (run.done) { c.close(); return; }
            await new Promise(r => run.wake.add(r));
          }
          if (closed) return;
          const e = run.events[i++];
          c.enqueue(encoder.encode(`id: ${e.seq}\ndata: ${JSON.stringify(e)}\n\n`));
          if (e.type === 'end' || e.type === 'exit') c.close();
        },
        cancel() { closed = true; },
      });
    }
    /** Who answers: an agent named in the message, else the chat's own agent. */
    function speaker(chat, text) {
      const named = agents.find(a => new RegExp(`(^|[^\\p{L}])@?${a.name}($|[^\\p{L}])`, 'iu').test(text));
      return (named ?? agents.find(a => a.id === chat.agentId) ?? main).id;
    }
    const answerTo = text => say((story.replies.find(r => r.on.test(text)) ?? { text: story.otherwise }).text);

    // ---- the board ----
    const boardId = 'demo-board';
    const columns = story.columns.map(([key, name], i) => ({ id: `demo-col-${key}`, name: say(name), position: (i + 1) * 1000 }));
    const doneColumn = columns.at(-1).id;
    const cards = story.cards.map((c, i) => ({ id: c.id, columnId: `demo-col-${c.column}`, title: say(c.title), description: say(c.text), priority: c.priority, position: (i + 1) * 1000, dueDate: day(c.due), archived: false, version: 1,
      agents: [c.agent], departments: [c.department], updatedAt: at(30 + i * 7), type: 'task', startDate: null, cover: null, labels: [], conversationId: c.chat ?? null }));
    const steps = new Map(story.cards.map(c => [c.id, (c.steps ?? []).map(([done, text]) => ({ id: next('step'), text: say(text), done, owner: null, dueDate: null }))]));
    const comments = new Map(cards.map(c => [c.id, []]));
    const progress = c => ({ done: steps.get(c.id).filter(s => s.done).length, total: steps.get(c.id).length });
    const cardView = c => ({ ...c, comments: comments.get(c.id).length, checklist: progress(c) });
    const boardMeta = () => ({ id: boardId, name: say(story.board), description: '', template: 'kanban', color: 'blue', departments: [], kind: 'company', archived: false, version: 1 });
    const boardView = () => ({ ...boardMeta(), columns, labels: [], cards: cards.filter(c => !c.archived).map(cardView) });
    const endOf = columnId => Math.max(0, ...cards.filter(c => c.columnId === columnId).map(c => c.position)) + 1000;
    const newCard = (body, conversationId = null) => {
      const columnId = columns.some(c => c.id === body.columnId) ? body.columnId : columns[0].id;
      const card = { id: next('card'), columnId, title: body.title, description: body.description ?? '', priority: body.priority ?? 'normal', position: endOf(columnId), dueDate: body.dueDate ?? null, archived: false, version: 1,
        agents: body.agents ?? [], departments: body.departments ?? [], updatedAt: iso(now()), type: body.type ?? 'task', startDate: body.startDate ?? null, cover: body.cover ?? null, labels: [], conversationId };
      cards.push(card); steps.set(card.id, []); comments.set(card.id, []);
      return card;
    };

    function decide(a, yes) {
      a.status = yes ? 'executed' : 'denied';
      a.decidedAt = iso(now());
      const chat = chats.get(a.chat);
      for (const m of chat?.messages ?? []) for (const p of m.parts ?? []) if (p.kind === 'tools') for (const c of p.calls) if (c.approvalId === a.id) { c.output = yes ? 'OK' : 'Denied'; c.isError = !yes; c.ms = 300; }
      const card = cards.find(c => c.id === a.card);
      if (yes && card) { card.columnId = doneColumn; card.position = endOf(doneColumn); card.version++; card.updatedAt = iso(now()); }
      if (chat) reply(chat, a.agent, say(yes ? a.yes : a.no));
    }

    // ---- the terminal: a few harmless commands over made-up files, never a real shell ----
    const terminals = new Map();
    let terminalSerial = 0;
    let terminalPrefs = {};
    const HOME = '/Users/demo/bakery-website';
    const PROMPT = '\x1b[34mdemo\x1b[0m bakery-website % ';
    const files = Object.fromEntries(Object.entries(story.files).map(([name, text]) => [name, say(text)]));
    function runCommand(line) {
      const [cmd, ...args] = line.trim().split(/\s+/);
      const rest = args.join(' ');
      switch (cmd) {
        case '': return '';
        case 'help': return say(story.terminalHelp);
        case 'ls': return Object.keys(files).join('  ');
        case 'pwd': return HOME;
        case 'whoami': return 'demo';
        case 'date': return new Date(now()).toString();
        case 'echo': return rest.replace(/^(["'])(.*)\1$/, '$2');
        case 'cat': return rest in files ? files[rest] : `cat: ${rest || '?'}: No such file or directory`;
        case 'team': return agents.map(a => `${a.name.padEnd(6)}${a.department}`).join('\n');
        case 'npm': return rest === 'test' ? say(story.terminalTest) : say(story.terminalOther);
        default: return say(story.terminalOther);
      }
    }
    function openTerminal(body) {
      const t = { id: `d0d0d0d0-0000-4000-8000-${String(++terminalSerial).padStart(12, '0')}`, line: '', history: [], events: [], done: false, wake: new Set() };
      terminals.set(t.id, t);
      printTo(t, `${say(story.terminalHello)}\n\n${PROMPT}`);
      return json(201, { id: t.id, cols: body?.cols ?? 80, rows: body?.rows ?? 24, shell: 'zsh', cwd: HOME });
    }
    function push(t, event) { t.events.push(event); for (const w of t.wake) w(); t.wake.clear(); }
    function printTo(t, text) { push(t, { type: 'output', seq: t.events.length + 1, data: text.replace(/\n/g, '\r\n') }); }
    function closeTerminal(t) { if (!t.done) { t.done = true; push(t, { type: 'exit', exitCode: 0 }); } }
    function typeInto(t, data) {
      // Arrow and other special keys arrive as escape sequences; only "up" means something here.
      const clean = data.replace(/\x1b\[20[01]~/g, '').replace(/\x1b[[O][0-9;]*[A-Za-z~]/g, k => (k.endsWith('A') ? '\x10' : ''));
      for (const ch of clean) {
        if (t.done) return;
        if (ch === '\r' || ch === '\n') {
          const line = t.line; t.line = '';
          if (line.trim()) t.history.push(line);
          if (line.trim() === 'exit') { printTo(t, '\n'); closeTerminal(t); return; }
          if (line.trim() === 'clear') { printTo(t, `\x1b[2J\x1b[H${PROMPT}`); continue; }
          const out = runCommand(line);
          printTo(t, `\n${out ? `${out}\n` : ''}${PROMPT}`);
        } else if (ch === '\x7f' || ch === '\b') { if (t.line) { t.line = [...t.line].slice(0, -1).join(''); printTo(t, '\b \b'); } }
        else if (ch === '\x04') { if (!t.line) { printTo(t, '\n'); closeTerminal(t); } }
        else if (ch === '\x03') { t.line = ''; printTo(t, `^C\n${PROMPT}`); }
        else if (ch === '\x10') { const old = t.history.at(-1); if (old) { printTo(t, `${'\b \b'.repeat(t.line.length)}${old}`); t.line = old; } }
        else if (ch >= ' ') { t.line += ch; printTo(t, ch); }
      }
    }
    function terminalRequest(method, path, body) {
      if (path === '/api/terminal') return json(200, { enabled: true, sessions: [...terminals.values()].filter(t => !t.done).map(t => ({ id: t.id, exited: false })) });
      if (path === '/api/terminal/prefs') { if (method === 'PUT') terminalPrefs = { ...terminalPrefs, ...body }; return json(200, { prefs: terminalPrefs }); }
      if (path === '/api/terminal/sessions' && method === 'POST') return openTerminal(body);
      const m = /^\/api\/terminal\/sessions\/([0-9a-f-]{36})(?:\/(input|resize|stop|stream))?(?:\?after=(\d+))?$/.exec(path);
      const t = m && terminals.get(m[1]);
      if (!t) return missing();
      if (m[2] === 'stream') return { status: 200, stream: events(t, Number(m[3] ?? 0)) };
      if (m[2] === 'resize') return json(200, { cols: body.cols, rows: body.rows });
      if (m[2] === 'input') { if (t.done) return json(409, { code: 'closed' }); typeInto(t, body.data); return json(200, { ok: true }); }
      closeTerminal(t);
      if (!m[2]) terminals.delete(t.id);
      return json(200, { ok: true });
    }

    // ---- the page's requests ----
    function chatRequest(method, path, body) {
      if (path === '/api/chat/agents' && method === 'GET') {
        return json(200, { departments: [...new Set(agents.map(a => a.department))].map(d => ({ id: d, name: d[0].toUpperCase() + d.slice(1), headId: null })),
          agents: agents.map(a => {
            const c = [...chats.values()].filter(x => x.agentId === a.id && !x.projectId && !x.archived).sort((x, y) => y.updatedAt.localeCompare(x.updatedAt))[0];
            const v = c && chatView(c);
            return { id: a.id, name: a.name, department: a.department, departmentId: a.department, mark: a.isPrimary ? 'main' : 'member', pinned: prefs.pinned.includes(a.id), hidden: prefs.hidden.includes(a.id),
              chat: v ? { id: v.id, preview: v.preview, updatedAt: v.updatedAt, ...(v.running ? { running: true } : {}), ...(v.waiting ? { waiting: v.waiting } : {}) } : null };
          }) });
      }
      if (path === '/api/chat/agents/prefs' && method === 'PUT') {
        for (const key of ['pinned', 'hidden']) if (key in body) prefs = { ...prefs, [key]: [...prefs[key].filter(id => id !== body.agentId), ...(body[key] ? [body.agentId] : [])] };
        return json(200, { prefs });
      }
      if (path === '/api/chat/last') { if (method === 'PUT') last = body?.last ?? body?.id ?? last; return json(200, { last: chats.has(last) ? last : null }); }
      if (path === '/api/chat/sidebar') { if (method === 'PUT') sidebar = { ...sidebar, ...body }; return json(200, { sidebar }); }
      if (path === '/api/chat/panel') { if (method === 'PUT') panel = { ...panel, ...body }; return json(200, { panel }); }
      if (path === '/api/chat/settings') return json(200, { settings: { notifyDone: false } });
      if (path === '/api/chat/projects' && method === 'GET') return json(200, { projects: [project] });
      if (path === '/api/chat/transcribe' && method === 'GET') return json(200, { available: false, missing: [] });
      if (path === '/api/chat/conversations') {
        if (method === 'GET') return json(200, { conversations: chatList() });
        const t = iso(now());
        const c = { id: next('chat'), title: body?.title ?? null, agentId: agents.some(a => a.id === body?.agentId) ? body.agentId : main.id, projectId: body?.projectId === project.id ? project.id : null, pinned: false, createdAt: t, updatedAt: t, messages: [] };
        chats.set(c.id, c);
        return json(201, { conversation: chatView(c) });
      }
      let m = /^\/api\/chat\/runs\/([^/?]+)\/(events|stop|steer)(?:\?after=(\d+))?$/.exec(path);
      if (m) {
        const run = runs.get(m[1]);
        if (!run) return missing();
        if (m[2] === 'events') return { status: 200, stream: events(run, Number(m[3] ?? 0)) };
        if (m[2] === 'steer') return json(409, { code: 'run_ended' });
        run.stopped = true;
        return json(200, { ok: true, status: run.done ? 'complete' : 'stopping' });
      }
      m = /^\/api\/chat\/conversations\/([^/?]+)(?:\/([a-z-]+))?(?:\?.*)?$/.exec(path);
      const c = m && chats.get(m[1]);
      if (!c) return missing();
      const part = m[2];
      if (!part) {
        if (method === 'DELETE') { chats.delete(c.id); return json(200, { ok: true }); }
        if (method === 'PATCH') for (const k of ['title', 'pinned', 'archived']) if (body?.[k] !== undefined) c[k] = body[k];
        return json(200, { conversation: chatView(c) });
      }
      if (part === 'messages') return json(200, { conversation: chatView(c), messages: c.messages, activeRunId: activeRun(c.id)?.id ?? null });
      if (part === 'runs' && method === 'POST') {
        const busy = activeRun(c.id);
        if (runs.has(body.runId)) return json(202, { runId: body.runId, replayed: true });
        if (busy) return json(409, { code: 'conversation_busy', runId: busy.id });
        const text = String(body.message ?? '');
        const user = { id: next('message'), role: 'user', content: text, parts: null, status: 'complete', runId: body.runId, durationMs: null, createdAt: iso(now()) };
        c.messages.push(user);
        c.title ??= plain(text).slice(0, 40) || null;
        c.updatedAt = user.createdAt;
        reply(c, speaker(c, text), answerTo(text), body.runId);
        return json(202, { runId: body.runId, userMessage: user });
      }
      if (part === 'stop') { const run = activeRun(c.id); if (run) run.stopped = true; return json(200, { ok: true, stopped: run ? 1 : 0 }); }
      if (part === 'usage') return json(200, { usage: [] });
      if (part === 'team') return json(200, { team: [], steps: [], apps: [] });
      if (part === 'schedule') return json(200, { schedule: null });
      if (part === 'memories' && method === 'GET') return json(200, { memories: [] });
      if (part === 'cards') {
        if (method === 'POST') return json(201, { card: cardView(newCard(body, c.id)) });
        return json(200, { cards: cards.filter(x => x.conversationId === c.id).map(x => ({ id: x.id, boardId, boardName: say(story.board), title: x.title, column: columns.find(k => k.id === x.columnId).name, columnId: x.columnId, done: x.columnId === doneColumn,
          archived: x.archived, priority: x.priority, type: x.type, agents: x.agents, comments: comments.get(x.id).length, checklist: progress(x), createdAt: x.updatedAt, updatedAt: x.updatedAt, activity: [] })), progress: { running: false, agents: [] } });
      }
      return missing();
    }

    function approvalRequest(method, path, body) {
      const [base, query = ''] = path.split('?');
      if (base === '/api/approvals') {
        const q = new URLSearchParams(query);
        return json(200, { approvals: approvals.filter(a => (!q.get('status') || a.status === q.get('status')) && (!q.get('agentId') || a.agent === q.get('agentId'))).map(approvalRow) });
      }
      const m = /^\/api\/approvals\/([0-9a-f-]{36})(?:\/(approve|deny))?$/i.exec(base);
      const a = m && approvals.find(x => x.id === m[1]);
      if (!a) return missing();
      if (!m[2]) return json(200, { approval: { ...approvalRow(a), params: a.params, paramsHash: a.hash, maskedFields: [], runScope: null } });
      if (method !== 'POST' || a.status !== 'pending' || (m[2] === 'approve' && body?.paramsHash !== a.hash)) return json(409, { code: 'approval_changed' });
      decide(a, m[2] === 'approve');
      return json(200, { approval: approvalRow(a), ...(m[2] === 'approve' ? { result: { ok: true } } : {}) });
    }

    function boardRequest(method, path, body) {
      if (path === '/api/boards') return json(200, { boards: [{ ...boardMeta(), cards: cards.filter(c => !c.archived).length, open: cards.filter(c => !c.archived && c.columnId !== doneColumn).length, toSort: 0 }], templates: [], colors: ['blue'] });
      if (path === '/api/boards/sync-departments') return json(200, { created: 0, departments: 0 });
      if (path === `/api/boards/${boardId}/overview`) return json(200, { tasks: [], total: 0, limited: false });
      if (path === `/api/boards/${boardId}`) return json(200, boardView());
      if (path === `/api/boards/${boardId}/cards` && method === 'POST') return json(201, cardView(newCard(body)));
      const m = /^\/api\/boards\/demo-board\/cards\/([^/?]+)(?:\/([a-z]+)(?:\/([^/?]+))?)?(?:\?.*)?$/.exec(path);
      const c = m && cards.find(x => x.id === m[1]);
      if (!c) return missing();
      const [, , part, item] = m;
      if (!part && method === 'PUT') {
        if (body.expectedVersion !== c.version) return json(409, { code: 'version_conflict', card: cardView(c) });
        for (const k of ['title', 'description', 'priority', 'dueDate', 'agents', 'departments', 'archived', 'type', 'startDate', 'cover']) if (body[k] !== undefined) c[k] = body[k];
        if (body.columnId !== undefined) {
          c.columnId = body.columnId;
          const before = cards.find(x => x.id === body.beforeCardId);
          c.position = before ? before.position - 1 : endOf(body.columnId);
        }
        c.version++; c.updatedAt = iso(now());
        return json(200, cardView(c));
      }
      if (part === 'checklist') {
        const list = steps.get(c.id);
        if (method === 'POST') list.push({ id: next('step'), text: body.text, done: false, owner: null, dueDate: null });
        if (method === 'PUT') {
          const s = list.find(x => x.id === item);
          if (!s) return missing();
          if (body.remove) list.splice(list.indexOf(s), 1); else for (const k of ['text', 'done', 'owner', 'dueDate']) if (body[k] !== undefined) s[k] = body[k];
        }
        return json(method === 'POST' ? 201 : 200, { items: list });
      }
      if (part === 'comments') {
        if (method === 'POST') comments.get(c.id).push({ id: next('comment'), authorKind: 'user', authorId: owner.id, body: body.body, createdAt: iso(now()) });
        return json(method === 'POST' ? 201 : 200, { comments: comments.get(c.id) });
      }
      const who = { kind: 'agent', id: main.id, name: main.name };
      if (part === 'page') {
        const chat = chats.get(c.conversationId);
        return json(200, { page: { openedBy: who, openedAt: at(600), people: c.agents.map(id => ({ kind: 'agent', id, name: nameOf(id), role: 'does' })), team: [{ id: owner.id, name: owner.full_name }], parent: null, subtasks: [], waitsFor: [], blocks: [],
          release: null, following: c.following === true, followers: c.following ? 1 : 0, chats: chat ? [{ id: chat.id, title: chat.title }] : [], spent: [], files: { count: 0, added: 0, removed: 0, paths: [] }, development: null } });
      }
      if (part === 'activity') return json(200, { items: [{ id: `created-${c.id}`, kind: 'event', at: at(600), actor: who, event: 'created', detail: '' },
        ...comments.get(c.id).map(x => ({ id: x.id, kind: 'comment', at: x.createdAt, actor: { kind: 'user', id: owner.id, name: owner.full_name }, text: x.body }))], more: false });
      if (part === 'chat') {
        const chat = chats.get(c.conversationId);
        return json(200, { conversation: chat ? { id: chat.id, title: chat.title } : null, progress: { running: !!chat && !!activeRun(chat.id), agents: c.agents.map(id => ({ id, name: nameOf(id) })) } });
      }
      if (part === 'follow') { c.following = body.on === true; return json(200, { following: c.following }); }
      if (part === 'schedule') return json(200, { schedule: null });
      if (part === 'people') return json(200, { people: c.agents.map(id => ({ kind: 'agent', id, name: nameOf(id), role: 'does' })) });
      return missing();
    }

    /** "Continue" on a task: its agent starts a new chat about it. */
    function continueTask(body) {
      const card = cards.find(c => c.id === body?.cardId);
      if (!card) return missing();
      const agentId = agents.some(a => a.id === body.agentId) ? body.agentId : card.agents[0] ?? main.id;
      const t = iso(now());
      const chat = { id: next('chat'), title: card.title, agentId, projectId: null, pinned: false, createdAt: t, updatedAt: t, messages: [
        { id: next('message'), role: 'user', content: card.title, parts: null, status: 'complete', runId: null, durationMs: null, createdAt: t }] };
      chats.set(chat.id, chat);
      card.conversationId = chat.id;
      reply(chat, agentId, say(story.onIt));
      return json(201, { conversation: { id: chat.id } });
    }

    function agentRequest(method, path) {
      if (path === '/api/agents') return json(200, { agents: agents.map(agentView) });
      const m = /^\/api\/agents\/([^/?]+)(?:\/([^?]+))?(?:\?.*)?$/.exec(path);
      const a = m && agents.find(x => x.id === m[1]);
      if (!a || method !== 'GET') return missing();
      if (!m[2]) return json(200, { agent: agentView(a) });
      if (m[2] === 'avatar') {
        // A layer set with its motion: the page's own player moves it, exactly as with a paired computer.
        const parts = Object.keys(faces[a.faceName] ?? {}).filter(p => p !== 'still');
        const tall = a.motion.engine === 'stick-figures';
        const views = tall ? { head: { x: 62 / 1024, y: 120 / 2048, w: 900 / 1024, h: 900 / 2048 }, half: { x: 0, y: 80 / 2048, w: 1, h: 1330 / 2048 } }
          : { head: { x: 65 / 768, y: 65 / 768, w: 638 / 768, h: 638 / 768 }, half: { x: 32 / 768, y: 32 / 768, w: 704 / 768, h: 704 / 768 } };
        const current = parts.length ? { id: faceVersion, kind: 'layers', label: a.name, createdAt: at(600), bytes: 0, parts, info: { source: a.motion.character, name: a.name, framing: 'full-body', style: 'flat-2d', views, motion: a.motion } } : null;
        return json(200, { current, versions: current ? [current] : [], forgotten: [], view: 'full', voice: null, voiceLanguage: null });
      }
      if (m[2] === 'avatar/picture') {
        const data = faces[a.faceName]?.[/[?&]part=([a-z_]+)/.exec(path)?.[1]];
        return data ? json(200, { version: faceVersion, type: 'image/webp', data }) : missing();
      }
      if (m[2] === 'avatar/face' && faces[a.faceName]) return json(200, { version: faceVersion, type: 'image/webp', data: faces[a.faceName].still, crop: 'head' });
      if (m[2] === 'permissions') return json(200, { agentId: a.id, memoryRead: ['owner', 'project', 'experience', 'task', 'people'], memoryWrite: ['project', 'experience', 'task'], sharedMemory: false,
        modes: { browser: 'ask', network: 'ask', message: 'ask', delete: 'ask', install: 'ask', money: 'ask', settings: 'ask' }, version: 1, stored: true });
      return missing();
    }

    /** Answers one request: { status, body } or { status, stream }. Unknown requests get a plain 404. */
    function answer(method, path, body) {
      if (path === '/api/auth/me') return json(200, { user: owner });
      if (path === '/api/me/agents-chart') { if (method === 'PUT') chart = { ...chart, ...body }; return json(200, { chart }); }
      if (path === '/api/agent-rules') return json(200, { rules: [], suggestions: [], departments: [], starter: [], precedence: false });
      if (path === '/api/models') return json(200, { models: [] });
      if (path.startsWith('/api/meetings')) return json(200, { meetings: [] });
      if (path === '/api/chat/task-continue' && method === 'POST') return continueTask(body);
      if (/^\/api\/personality-library\/assigned\/[^/]+$/.test(path) && method === 'GET') return json(200, { assignment: null });
      if (path.startsWith('/api/specialty-templates/assigned/')) return json(200, { templates: [] });
      if (path.startsWith('/api/skill-library/agents/') && method === 'GET') return json(200, { revision: 0, selected: [] });
      if (path.startsWith('/api/terminal')) return terminalRequest(method, path, body);
      if (path.startsWith('/api/chat/')) return chatRequest(method, path, body);
      if (path.startsWith('/api/approvals')) return approvalRequest(method, path, body);
      if (path.startsWith('/api/boards')) return boardRequest(method, path, body);
      if (path.startsWith('/api/agents')) return agentRequest(method, path);
      return missing();
    }
    return { answer: (method, path, body) => { const r = answer(method, path, body); return r.stream ? r : { status: r.status, body: clone(r.body) }; } };
  }

  /** Answers the page's own /api requests here; page files still come from the app, everything else is refused. */
  function install(win, demo) {
    const load = win.fetch.bind(win);
    win.fetch = async (input, init = {}) => {
      const url = new URL(typeof input === 'string' ? input : input.url ?? String(input), win.location.href);
      if (url.origin !== new URL(win.location.href).origin && url.host !== win.location.host) throw new TypeError('The demo has no network');
      if (!url.pathname.startsWith('/api/')) return load(input, init);
      if (init.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      let body;
      try { body = typeof init.body === 'string' ? JSON.parse(init.body) : undefined; } catch { body = undefined; }
      const r = demo.answer((init.method ?? 'GET').toUpperCase(), url.pathname + url.search, body);
      if (r.status === 404) win.girruDemoMisses?.push(`${init.method ?? 'GET'} ${url.pathname}${url.search}`);
      return r.stream ? new Response(r.stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
        : new Response(JSON.stringify(r.body), { status: r.status, headers: { 'Content-Type': 'application/json' } });
    };
  }

  if (typeof module === 'object' && module.exports) { module.exports = { createDemo, install }; return; }
  const shell = root.girruShell;
  if (!shell || shell.demo !== true) return;
  const wanted = shell.language && shell.language !== 'system' ? shell.language : root.navigator.language;
  install(root, createDemo(root.girruDemoStory, { lang: /^de\b/i.test(wanted) ? 'de' : 'en', faces: root.girruDemoFaces ?? {} }));
})(typeof globalThis === 'undefined' ? this : globalThis);
