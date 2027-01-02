/** Settings > Models and replies: what is known about one coding app, with a real test. Unknown is said as unknown. */
import type { AiTool } from './FirstRunSetup';
import type { MenuItem } from './desktop-ui';
import { ContextMenu, IconButton, useMenu } from './desktop-ui';
import { ProviderMark } from './providers';
import { UiIcon, type UiIconName } from './ui-icons';
import { tr, dateLocale } from './i18n';

export type HealthState = 'ok' | 'not_installed' | 'not_signed_in' | 'plan_blocked' | 'no_answer' | 'testing';
export type AppHealth = { state: HealthState; /** When the test began or answered (ms). */ at: number };
/** The state word of a coding app. Connected only after a real answer; a saved sign-in alone is "Signed in". */
export function appState(tool: Pick<AiTool, 'installed' | 'signedIn'> | undefined, health?: HealthState): { tone: 'ready' | 'warn' | 'off'; word: string } {
  if (health === 'testing') return { tone: 'off', word: tr('reply.healthTesting') };
  if (health === 'plan_blocked') return { tone: 'warn', word: tr('reply.healthPlanDoesNotAllowIt') };
  if (health === 'no_answer') return { tone: 'warn', word: tr('reply.healthNoAnswer') };
  if (!tool?.installed || health === 'not_installed') return { tone: 'off', word: tr('reply.notInstalled') };
  if (!tool.signedIn || health === 'not_signed_in') return { tone: 'warn', word: tr('reply.signInNeeded') };
  return health === 'ok' ? { tone: 'ready', word: tr('reply.healthConnected') } : { tone: 'ready', word: tr('usage.signedIn') };
}

const MAY: [UiIconName, string, string][] = [
  ['file', 'usage.readAndEditFiles', 'usage.withYourOk'], ['terminal', 'usage.runCommands', 'usage.girruOnly'],
  ['globe', 'usage.searchTheWeb', 'usage.off'], ['screen', 'usage.controlTheScreen', 'usage.off'],
];

export function CodingAppDetails({ id, name, tool, health, usedBy, more, onTest, onPermissions, onClose }: { id: string; name: string; tool?: AiTool; health?: AppHealth; usedBy: string[]; more: MenuItem[]; onTest: () => void; onPermissions?: () => void; onClose: () => void }) {
  const state = appState(tool, health?.state), menu = useMenu();
  return <aside className="reply-details" aria-label={`${tr('usage.details')}: ${name}`}>
    <header><ProviderMark id={id} size={28}/><div><h3>{name}</h3><span className="st-state" data-state={state.tone} role="status"><i aria-hidden="true"/>{state.word}</span></div><IconButton icon="close" label={tr('usage.closeDetails')} onClick={onClose}/></header>
    <dl>
      <dt>{tr('usage.account')}</dt><dd>{tool?.signedIn ? tr('usage.yourPlanSignedInHere') : tr('reply.signInNeeded')}</dd>
      <dt>{tr('usage.usedBy')}</dt><dd>{usedBy.length ? <bdi>{usedBy.slice(0, 6).join(', ')}{usedBy.length > 6 ? ` +${usedBy.length - 6}` : ''}</bdi> : tr('usage.noAgentYet')}</dd>
    </dl>
    {health?.state === 'ok' && <p className="reply-details-proof">{tr('usage.lastTestPassed', { time: new Date(health.at).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' }) })}</p>}
    <h4>{tr('usage.planLimits')}</h4><p>{tr('usage.limitsNotReportedLong')}</p>
    <h4>{tr('usage.mayDoInGirru')}</h4>
    <ul>{MAY.map(([icon, what, value]) => <li key={what}><UiIcon name={icon} size={15}/><span>{tr(what)}</span><small>{tr(value)}</small></li>)}</ul>
    <p className="reply-details-fine">{tr('usage.generalRule')}</p>
    <div className="reply-details-actions">
      <button type="button" disabled={!tool?.installed || health?.state === 'testing'} title={tr('usage.testUses')} onClick={onTest}><UiIcon name="refresh" size={13}/>{tr('usage.testNow')}</button>
      {onPermissions && <button type="button" onClick={onPermissions}><UiIcon name="shield" size={13}/>{tr('usage.permissionsMore')}</button>}
      {more.length > 0 && <IconButton icon="more" label={tr('usage.moreActions')} onClick={e => menu.at(e, more)}/>}
    </div>
    <p className="reply-details-fine">{tr('usage.testUses')}</p>
    <ContextMenu menu={menu.menu} onClose={menu.close}/>
  </aside>;
}
