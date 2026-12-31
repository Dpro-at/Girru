import type React from 'react';
import {useState} from 'react';
import type {SessionClient} from './session';
import {useComputerOverview} from './ComputerDevices';
import {DproAccountPanel} from './DproAccountPanel';
import {AccountTwoFactor, ThisComputerCheck, useAccountStatus} from './ComputerJoin';
import {computerName, useComputerLook} from './ComputerLook';
import {ComputerEnrollment} from './ComputerEnrollment';
import {ComputerLinkControls, ComputerDirectControls} from './ComputerLinkControls';
import {ComputerSyncWorkspace} from './ComputerSyncWorkspace';
import {ComputerTaskRules, TasksAtOnce, ComputerAiTool} from './ComputerTaskRules';
import {ComputerShare} from './ComputerShare';
import {UiIcon} from './ui-icons';
import { tr } from './i18n';

/** CP12 D: Settings › Computers is one page. The computers themselves live on the Computers page
 * (right-click there to rename or forget); the account and two-step sign-in live in Settings › Account. */
export function ComputerSettings({client, onApprovals}: {client: SessionClient; onApprovals?: () => void}) {
  const view = useComputerOverview();
  const [notice, setNotice] = useState('');
  const [copyOpen, setCopyOpen] = useState(false);
  const devices = (view?.devices ?? []).filter(d => d.state !== 'revoked');
  const usable = !!view && (view.testOnly || !!view.configured);
  const account = useAccountStatus(client, !usable);
  const {look} = useComputerLook(client, true);
  const names = Object.fromEntries(devices.map(d => [d.id, computerName(look, d.id, d.name)]));
  return <div className="phone-settings computer-settings">
    <div className="phone-main">
      <header className="phone-head"><div><h2 className="settings-page-title">{tr('computer.computers')}</h2><p className="settings-page-desc">{tr('computer.whatThisComputerDoesWith')}</p></div></header>
      {notice && <p role="status" className="fine-print">{notice}</p>}
      <ComputerAiTool client={client}/>
      <ComputerTaskRules client={client} deviceNames={names} part="main"/>
      <TasksAtOnce client={client}/>
      <div className="phone-list" role="list"><div className="phone-row" role="listitem">
        <span className="phone-tile"><UiIcon name="layers" size={15}/></span>
        <span className="phone-row-text"><b>{tr('computer.whatANewComputerCan')}</b><small>{tr('computer.nothingGoesUntilYouPress')}</small></span>
        <button type="button" className="cp-link" aria-expanded={copyOpen} onClick={() => setCopyOpen(o => !o)}>{tr('computer.agentsSkillsRules')}</button>
      </div></div>
      {copyOpen && (usable ? <ComputerShare client={client}/> : <NotReadyYet account={account}/>)}
      <details className="cp-advanced"><summary>{tr('computer.advanced')}</summary>
        <ComputerTaskRules client={client} deviceNames={names} part="advanced"/>
        {usable && view && <>
          {devices.length > 0 && <section className="cp-block"><b className="cp-h">{tr('computer.sameWiFi')}</b>
            {devices.map(d => <section key={d.id} className="computer-connection" aria-label={names[d.id]}><p className="section-label"><UiIcon name="screen" size={13}/> {names[d.id]}</p><ComputerDirectControls client={client} view={view} device={d} onNotice={setNotice}/></section>)}
          </section>}
          <details><summary>{tr('computer.shareOneItemWithOne')}</summary><ComputerSyncWorkspace client={client} devices={view.devices} onApprovals={onApprovals}/></details>
        </>}
        <details><summary>{tr('computer.addAComputerWithA')}</summary><ThisComputerCheck client={client}/>{view && <ComputerLinkControls client={client} view={view} onNotice={setNotice}/>}<ComputerEnrollment client={client}/></details>
      </details>
    </div>
  </div>;
}

/** CP12 D: the Dpro account part of Settings › Account (who is signed in here, two-step, a lost computer, history). */
export function ComputerAccountPart({client}: {client: SessionClient}) {
  return <div className="computer-task-rules cp-account" aria-label={tr('computer.dproAccount')}>
    <AccountSafety client={client}/>
    <section className="cp-block"><b className="cp-h">{tr('computer.safety')}</b>
      <div className="cp-list" role="list">
        <AccountTwoFactor client={client}/>
        <div className="cp-list-row" role="listitem"><span className="cp-tile" style={{'--tint': '#F29BC0'} as React.CSSProperties}><UiIcon name="alert" size={16}/></span><span className="cp-choice-text"><span>{tr('computer.aLostOrStolenComputer')}</span><small>{tr('computer.rightClickItInComputers')}</small></span></div>
        <div className="cp-list-row" role="listitem"><span className="cp-tile" style={{'--tint': '#C4A5FF'} as React.CSSProperties}><UiIcon name="history" size={16}/></span><DproAccountPanel client={client}/></div>
      </div>
    </section>
  </div>;
}

/** Why a place is still empty, in one sentence: not signed in, this computer still waiting, or getting ready. */
function NotReadyYet({account}: {account: ReturnType<typeof useAccountStatus>}) {
  const self = account?.view?.devices?.find(d => d.id === account?.view?.deviceId);
  const [title, text] = account === undefined ? [tr('computer.reading'), '']
    : account === null || !account.connected && account.reconnect === 'failed' ? [tr('computer.accountCantBeReached'), tr('computer.checkTheInternetConnection')]
    : !account.connected ? [tr('computer.notInYourAccountYet'), tr('computer.openComputersToAddIt')]
    : account.view?.deviceStatus === 'pending' ? [tr('computer.isWaitingToBeAdded', { name: self?.label ?? tr('computer.thisComputerTitle') }), tr('computer.openComputersToFinishAdding')]
    : [tr('computer.gettingYourComputersReady'), tr('computer.thisTakesAFewSeconds')];
  return <div className="phone-empty" role="status"><UiIcon name="screen" size={24}/><b>{title}</b>{text && <p>{text}</p>}</div>;
}

/** CP6d Account and safety: who is signed in and the everyday actions; recovery, history and deleting the account stay under Account and workspaces…. */
function AccountSafety({client}: {client: SessionClient}) {
  const status = useAccountStatus(client);
  const [notice, setNotice] = useState('');
  const [confirm, setConfirm] = useState(false);
  if (!status?.connected) return <p className="fine-print">{status === null || status?.reconnect === 'failed' ? tr('computer.yourDproAccountCanT') : tr('computer.notSignedInToYour')}</p>;
  const self = status.view?.devices?.find(d => d.id === status.view?.deviceId);
  const email = client.getSnapshot().user?.email;
  return <section className="cp-block">
    <div className="cp-card"><span className="cp-tile" style={{'--tint': '#9DBBFF'} as React.CSSProperties}><UiIcon name="shield" size={18}/></span>
      <span className="cp-choice-text"><span>{email ?? tr('computer.yourDproAccount')}</span><small>{tr('computer.signedInOn')} {self?.label ?? tr('computer.thisComputer')} · {status.view?.deviceStatus === 'approved' ? tr('computer.addedToYourAccount') : tr('computer.waitingToBeAdded')}</small></span>
      {!confirm ? <button type="button" className="cp-soft" onClick={() => setConfirm(true)}>{tr('computer.signOutThisComputer')}</button>
        : <span className="computer-task-actions"><button type="button" className="cp-soft" onClick={() => setConfirm(false)}>{tr('computer.cancel')}</button><button type="button" className="danger" onClick={() => void client.request({method: 'POST', path: '/api/computers/account/signout', body: {}}).then(r => setNotice(r.status === 200 ? tr('computer.signedOutYourWorkStays') : tr('computer.itCouldNotSignOut'))).finally(() => setConfirm(false))}>{tr('computer.signOut')}</button></span>}
    </div>
    {notice && <p role="status" className="cp-note">{notice}</p>}
  </section>;
}
