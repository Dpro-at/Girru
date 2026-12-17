// R40 (board 2): an agent's rule idea is a normal request in Approvals › Waiting for me. Its button says
// what happens: Add rule (or Deny). Owner only (the rules API is owner-only; a member reads nothing here).
// Lines from the owner's home-folder files come in as rules by themselves (Library › Rules). New or changed
// lines from a project's own files wait here, one request per file, each line with a tick (Mohamed, 2026-12-17).
import { useCallback, useEffect, useState } from 'react';
import type { SessionClient } from './session';
import { Avatar } from './desktop-ui';
import { UiIcon } from './ui-icons';
import { tr } from './i18n';

export type RuleIdea = { id: string; text: string; when: string | null; projectId: string | null; who: 'all' | 'agents' | 'departments'; targets: string[]; suggestedBy: string | null; reason: string | null; createdAt: string; source?: string; lines?: RuleIdea[]; file?: string; notes?: boolean };

const NOTES = 'Not a rule?';
/** What waits for the owner: each agent's idea, and one request per file for lines read from files. */
export function ruleIdeas(suggestions: readonly RuleIdea[]): RuleIdea[] {
  const out: RuleIdea[] = [], groups = new Map<string, RuleIdea>();
  for (const s of suggestions) {
    if (s.source !== 'file') { out.push(s); continue; }
    const notes = !!s.reason?.startsWith(NOTES);
    const file = notes ? '' : (s.reason ?? '').replace(/^From /, '');
    const key = `file:${s.projectId ?? ''}:${notes ? 'notes' : file}`;
    const g = groups.get(key);
    if (g) g.lines!.push(s);
    else { const n: RuleIdea = { ...s, id: key, lines: [s], file, notes }; groups.set(key, n); out.push(n); }
  }
  return out;
}

export function useRuleIdeas(client: SessionClient, enabled: boolean, every = 10_000) {
  const [ideas, setIdeas] = useState<RuleIdea[]>([]);
  const [projects, setProjects] = useState<Record<string, string>>({});
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion(v => v + 1), []);
  useEffect(() => {
    if (!enabled) { setIdeas([]); return; }
    let on = true;
    const load = async () => {
      try {
        const r = await client.request({ method: 'GET', path: '/api/agent-rules' } as never);
        const list = r.status === 200 ? ruleIdeas(((r.body as { suggestions?: RuleIdea[] } | null)?.suggestions) ?? []) : [];
        if (!on) return;
        setIdeas(list);
        if (list.some(i => i.projectId)) {
          const p = await client.request({ method: 'GET', path: '/api/chat/projects' } as never).catch(() => null);
          const map = Object.fromEntries((((p?.body as { projects?: { id: string; name?: string }[] } | null)?.projects) ?? []).map(x => [x.id, x.name ?? '']));
          if (on) setProjects(map);
        }
      } catch { if (on) setIdeas([]); }
    };
    void load();
    const t = every ? setInterval(() => void load(), every) : null;
    return () => { on = false; if (t) clearInterval(t); };
  }, [client, enabled, version, every]);
  const one = useCallback(async (id: string, use: boolean) => (await client.request({ method: 'POST', path: `/api/agent-rules/${encodeURIComponent(id)}/${use ? 'accept' : 'dismiss'}` } as never)).status === 200, [client]);
  /** For a file's request, `keep` names the ticked lines: they are added, the others denied. */
  const decide = useCallback(async (id: string, use: boolean, keep?: readonly string[]) => {
    const group = ideas.find(i => i.id === id)?.lines;
    let ok = true;
    if (group) { for (const l of group) ok = (await one(l.id, use && (!keep || keep.includes(l.id)))) && ok; }
    else ok = await one(id, use);
    reload();
    return ok;
  }, [ideas, one, reload]);
  return { ideas, projects, decide, reload };
}

const asker = (i: RuleIdea, names: Record<string, string>) => (i.suggestedBy ? names[i.suggestedBy] ?? tr('approval.anAgent') : 'Girru');

export function RuleIdeaRow({ idea, names, selected, disabled, onOpen }: { idea: RuleIdea; names: Record<string, string>; selected: boolean; disabled: boolean; onOpen: () => void }) {
  const who = asker(idea, names);
  if (idea.lines) {
    const label = idea.notes ? tr('rule-ideas.notesWaiting', { count: idea.lines.length }) : idea.lines.length === 1 ? tr('rule-ideas.fileOneLine', { file: idea.file ?? '' }) : tr('rule-ideas.fileLines', { file: idea.file ?? '', count: idea.lines.length });
    return <button type="button" className="approval-row" data-rule-idea={idea.id} aria-pressed={selected} disabled={disabled} title={label} onClick={onOpen} aria-label={label}>
      <span className="approval-category" data-category="other"><UiIcon name="file" size={17}/></span>
      <span className="approval-row-copy"><strong dir="auto">{label}</strong>
        <span className="approval-requester"><bdi dir="auto">{idea.lines[0].text}</bdi></span></span>
    </button>;
  }
  return <button type="button" className="approval-row" data-rule-idea={idea.id} aria-pressed={selected} disabled={disabled} title={idea.text} onClick={onOpen}
    aria-label={tr('rule-ideas.wantsToAdd', { name: who, text: idea.text })}>
    <span className="approval-category" data-category="other"><UiIcon name="scale" size={17}/></span>
    <span className="approval-row-copy"><strong dir="auto">{tr('rule-ideas.wantsToAdd', { name: who, text: idea.text })}</strong>
      <span className="approval-requester"><Avatar name={who} size={16}/><bdi>{who}</bdi></span></span>
  </button>;
}

export function RuleIdeaInspector({ idea, names, projects, onDecide, onBack }: { idea: RuleIdea; names: Record<string, string>; projects: Record<string, string>; onDecide: (use: boolean, keep?: readonly string[]) => Promise<boolean>; onBack: () => void }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [keep, setKeep] = useState<string[]>(() => idea.notes ? [] : (idea.lines ?? []).map(l => l.id));
  if (idea.lines) {
    const lines = idea.lines;
    const go = async (use: boolean) => { setBusy(true); setNote(''); try { if (!(await onDecide(use, keep))) setNote(tr('rule-ideas.notSaved')); } catch { setNote(tr('rule-ideas.notSaved')); } finally { setBusy(false); } };
    const where = idea.projectId ? projects[idea.projectId] || tr('agent-rules.oneProject') : tr('agent-rules.everywhere');
    return <>
      <header><button className="approval-back" title={tr('approval.backToRequests')} aria-label={tr('approval.backToRequests')} disabled={busy} onClick={onBack}><UiIcon name="arrow-left" size={16}/></button>
        <span className="approval-detail-icon" data-category="other"><UiIcon name="file" size={22}/></span><div><h3>{idea.notes ? tr('rule-ideas.notesTitle') : tr('rule-ideas.fileTitle')}</h3><p className="approval-asker"><bdi dir="auto">{idea.notes ? where : idea.file}</bdi></p></div></header>
      <div className="approval-detail-scroll">
        <p className="rule-file-lead">{idea.notes ? tr('rule-ideas.notesLead') : tr('rule-ideas.fileLead')}</p>
        <dl className="approval-plain"><div><dt>{tr('rule-ideas.where')}</dt><dd>{where}</dd></div><div><dt>{tr('rule-ideas.who')}</dt><dd>{tr('rule-ideas.allAgents')}</dd></div></dl>
        <ul className="rule-file-lines">{lines.map(l => <li key={l.id}><label><input type="checkbox" checked={keep.includes(l.id)} disabled={busy} onChange={e => setKeep(k => e.target.checked ? [...k, l.id] : k.filter(x => x !== l.id))}/><span dir="auto">{l.text}</span></label></li>)}</ul>
      </div>
      <footer className="approval-decision"><section className="approval-box" role="group" aria-label={tr('approval.waitsForYou')}>
        <div className="approval-box-ask"><span className="approval-box-buttons">
          <button className="approval-main" data-level="careful" disabled={busy || !keep.length} onClick={() => void go(true)}>{keep.length === 0 ? tr('rule-ideas.addRules') : keep.length === 1 ? tr('rule-ideas.addOne') : tr('rule-ideas.addCount', { count: keep.length })}</button>
          <button className="approval-other" disabled={busy} onClick={() => void go(false)}>{tr('rule-ideas.denyAll')}</button></span></div>
        <p className="moment-hint">{tr('rule-ideas.untickedDropped')}</p>{note && <p className="approval-error" role="alert">{note}</p>}
      </section></footer>
    </>;
  }
  const who = asker(idea, names);
  const whoFollows = idea.who === 'all' ? tr('rule-ideas.allAgents') : idea.who === 'agents' ? idea.targets.map(t => names[t] ?? t).join(', ') : idea.targets.join(', ');
  const go = async (use: boolean) => { setBusy(true); setNote(''); try { if (!(await onDecide(use))) setNote(tr('rule-ideas.notSaved')); } catch { setNote(tr('rule-ideas.notSaved')); } finally { setBusy(false); } };
  return <>
    <header><button className="approval-back" title={tr('approval.backToRequests')} aria-label={tr('approval.backToRequests')} disabled={busy} onClick={onBack}><UiIcon name="arrow-left" size={16}/></button>
      <span className="approval-detail-icon" data-category="other"><UiIcon name="scale" size={22}/></span><div><h3>{tr('rule-ideas.addARule')}</h3><p className="approval-asker"><Avatar name={who} size={16}/><bdi>{who}</bdi></p></div></header>
    <div className="approval-detail-scroll">
      <p className="rule-idea-text" dir="auto">{idea.when ? tr('rule-ideas.whenText', { when: idea.when, text: idea.text }) : idea.text}</p>
      <dl className="approval-plain">
        <div><dt>{tr('rule-ideas.where')}</dt><dd>{idea.projectId ? projects[idea.projectId] || tr('agent-rules.oneProject') : tr('agent-rules.everywhere')}</dd></div>
        <div><dt>{tr('rule-ideas.who')}</dt><dd>{whoFollows}</dd></div>
        <div><dt>{tr('rule-ideas.askedBy')}</dt><dd>{who}</dd></div>
        {idea.reason && <div><dt>{tr('rule-ideas.why')}</dt><dd dir="auto">{idea.reason}</dd></div>}
      </dl>
    </div>
    <footer className="approval-decision"><section className="approval-box" role="group" aria-label={tr('approval.waitsForYou')}>
      <div className="approval-box-ask"><span className="approval-box-buttons">
        <button className="approval-main" data-level="careful" disabled={busy} onClick={() => void go(true)}>{tr('rule-ideas.addRule')}</button>
        <button className="approval-other" disabled={busy} onClick={() => void go(false)}>{tr('approval.deny')}</button></span></div>
      <p className="moment-hint">{tr('rule-ideas.changeLater')}</p>{note && <p className="approval-error" role="alert">{note}</p>}
    </section></footer>
  </>;
}
