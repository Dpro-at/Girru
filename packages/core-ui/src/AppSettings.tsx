import {ScreenControlSwitch} from './ScreenControlSwitch';
import {MindReachSettings} from './MindReachSettings';
import {ComputerSettings,ComputerAccountPart} from './ComputerSettings';
import { AvatarPage } from './AvatarSettings';
import { VoiceSettings } from './VoiceSettings';
import {FooterSettings} from './FooterSettings';
import {LiveWallpaperSettings} from './LiveWallpaperSettings';
import {ChatNoticeSettings} from './ChatNoticeSettings';
import {NoticeSettingsPanel} from './Notifications';
import {WorkspacePackSettings} from './WorkspacePackSettings';
import {PreferenceGroup,PreferenceRow} from './Preferences';
import {AccountSettings} from './SettingsAccount';
import {ReplySettingsPage} from './ReplySettingsPage';
import {SavedKeys} from './SavedKeys';
import {SshKeysSettings} from './SshKeysSettings';
import {AgentPermissionsGrid} from './AgentPermissionsGrid';
import {PermissionsSettings,VerificationSettings as SignInAndReviewers} from './SecuritySettings';
import {ReviewerPoliciesSettings} from './ReviewerPoliciesSettings';
import {ConnectionsSettings} from './ConnectionsSettings';
import {AgentConnectSettings} from './AgentConnectSettings';
import {UpdateSettings} from './UpdateSettings';
import {DepartmentsSettings} from './DepartmentsSettings';
import {SpecialtyUpdates} from './SpecialtyUpdates';
import {SettingsBackups} from './SettingsBackups';
import {SettingsStatus,readSecurityStatus,statusNeedsOwner} from './SettingsStatus';
import {SettingsVault} from './SettingsVault';
import {readRecoveryStatus} from './BackupRecovery';
import {TeamSettings} from './TeamSettings';
import { SettingsDatabase } from './SettingsDatabase';
import {PhoneSettings} from './PhoneSettings';
import {AppUpdateSettings,appUpdateBridge} from './AppUpdateSettings';
import {BrowserSettings} from './BrowserSettings';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { SessionClient } from './session';
import { useAppInfo } from './app-navigation';
import type { ThemePreference } from './app-navigation';
import { MemorySettings, MEMORY_PANES } from './MemorySettings';
import type { MemorySettingsPane } from './MemorySettings';
import { UiIcon } from './ui-icons';
import { McpSection } from './ToolSections';
import type { UiIconName } from './ui-icons';
import { tr, trn } from './i18n';
/** Places that are sections of their own; their Settings rows open them. MCP connections stays in Settings with its places nested, like Memory. */
type Tool='mcp'|'library';
type Place='team'|'browser'|'voice'|'avatar'|'general'|'account'|'replies'|'move'|'permissions'|'verification'|'approval-rules'|'keys'|'ssh-keys'|'accounts'|'channels'|'phone'|'computers'|'memory'|'departments'|'apps'|Tool|'backups'|'database'|'vault'|'status'|'about';
/** Old names ('models', 'sharing', 'connections') still open their places. */
export type SettingsTab=Place|'models'|'sharing'|'connections';
type Row={value:Place;label:string;icon:UiIconName;words:string;note?:string;jump?:boolean};
// Search finds settings inside the pages, not only page names.
const ROWS:Record<Place,Row>={
 voice:{value:'voice',get label() { return tr('app.voice'); },icon:'speaker',words:'voice speech audio generate clone saved voices microphone text to speech local models',get note() { return tr('app.howYourAgentsSoundEverything'); }},
 avatar:{value:'avatar',get label() { return tr('app.avatar'); },icon:'person',words:'avatar look face picture 2d 3d model glb vrm layers versions expressions gallery change girl boy body style',get note() { return tr('app.howYourAgentsLookPick'); }},
 general:{value:'general',get label() { return tr('app.general'); },icon:'sun',words:'theme appearance light dark system footer sections icons language english notifications notify done cards do not disturb quiet sound touch id live wallpapers desktop background preview',get note() { return tr('app.appearanceTheFooterAndNotifications'); }},
 account:{value:'account',get label() { return tr('app.account'); },icon:'contact',words:'two-step sign-in authenticator recovery codes password sign out everywhere devices sessions email role',get note() { return tr('app.yourIdentityTwoStepSign'); }},
 replies:{value:'replies',get label() { return tr('app.modelsAndReplies'); },icon:'cpu',words:'models tools main agent primary model ollama local coding apps claude code codex gemini antigravity answer chat reply source',get note() { return tr('app.chooseWhereYourAgentsGet'); }},
 move:{value:'move',get label() { return tr('app.shareSettings'); },icon:'archive',words:'move another computer export import file agents personalities specialties skills bring in take',get note() { return tr('app.moveYourGeneralSetupTo'); }},
 permissions:{value:'permissions',get label() { return tr('app.permissions'); },icon:'sliders',words:'what agents may do actions tools memory allow ask never browser internet messages delete install money coverage',get note() { return tr('app.whatEachAgentMayDo'); }},
 verification:{value:'verification',get label() { return tr('app.verification'); },icon:'check',words:'sign-in methods password passkeys reviewers who can authorize two-person',get note() { return tr('app.signInMethodsAndReview'); }},
 'approval-rules':{value:'approval-rules',get label() { return tr('app.approvalRules'); },icon:'shield',words:'rules people must agree quorum activate withdraw',get note() { return tr('app.whenSeveralPeopleMustAgree'); }},
 'ssh-keys':{value:'ssh-keys',get label() { return tr('app.sshKeys'); },icon:'key',words:'ssh keys public key fingerprint ed25519 rsa ecdsa id_ed25519 ~/.ssh config hosts copy',get note() { return tr('app.sshKeysOnThisComputer'); }},
 status:{value:'status',get label() { return tr('security-status.place'); },icon:'shield',words:'security status protection protected encryption encrypted keychain safe check self-check details',get note() { return tr('security-status.note'); }},
 vault:{value:'vault',get label() { return tr('footer.vault'); },icon:'lock',words:'vault passwords keys passphrase touch id lock recovery code import',get note() { return tr('vault.sNote'); }},
 keys:{value:'keys',get label() { return tr('app.savedKeys'); },icon:'key',words:'secrets tokens passwords key store older chats',get note() { return tr('app.keysYouPastedInChats'); }},
 accounts:{value:'accounts',get label() { return tr('app.accounts'); },icon:'contact',words:'connections accounts genvr world account connect disconnect test publication',get note() { return tr('app.accountsConnectedToThisWorkspace'); }},
 channels:{value:'channels',get label() { return tr('app.channels'); },icon:'message',words:'messaging services telegram discord whatsapp trusted senders conversations automatic replies',get note() { return tr('app.messagingServicesAndTrustedSenders'); }},
 computers:{value:'computers',get label() { return tr('app.computers'); },icon:'screen',words:'computers devices task target remote linked add forget wi-fi share account recover',get note() { return tr('app.yourOtherComputers'); }},
 phone:{value:'phone',get label() { return tr('app.phone'); },icon:'mobile',words:'phone mobile iphone android pair qr code app relay wi-fi forget signed in',get note() { return tr('app.useGirruFromYourPhone'); }},
 mcp:{value:'mcp',get label() { return tr('app.mcpConnections'); },icon:'tool',words:'mcp connections connectors tools servers add import coding apps genvr-local',get note() { return tr('app.toolsYourAgentsReachThrough'); }},
 memory:{value:'memory',get label() { return tr('app.memory'); },icon:'database',words:MEMORY_PANES.map(p=>p.label).join(' ')+' memory rules sources access night idle charging schedule library folders hidden keys',get note() { return tr('app.memoryRulesSourcesAndAccess'); }},
 departments:{value:'departments',get label() { return tr('app.departments'); },icon:'building',words:'departments teams groups rename move agents new department',get note() { return tr('app.theDepartmentsOfYourAgents'); }},
 browser:{value:'browser',get label() { return tr('app.browser'); },icon:'globe',words:'browser web pages downloads sites camera microphone location sign-ins cookies clear agents tabs',get note() { return tr('app.webPagesInsideGirruFor'); }},
 apps:{value:'apps',get label() { return tr('app.myApps'); },icon:'layers',words:'applications my apps store add-ons catalogue private',jump:true},
 library:{value:'library',get label() { return tr('app.library'); },icon:'book',words:'personalities specialties skills library',jump:true},
 database:{value:'database',get label() { return tr('app.database'); },icon:'database',words:'database online server sftp ssh vps link same work every computer recovery key sync',get note() { return tr('app.yourWorkOnlineOnYour'); }},
 team:{value:'team',get label() { return tr('team-settings.title'); },icon:'users',words:'team people invite members share projects company staff colleagues',get note() { return tr('team-settings.emptyText'); }},
 backups:{value:'backups',get label() { return tr('app.backups'); },icon:'shield',words:'backup back up restore daily copy save data folder keep undo',get note() { return tr('app.yourDataSavedEveryDay'); }},
 about:{value:'about',get label() { return tr('app.aboutAndUpdates'); },icon:'info',words:'version updates check connection installation log folder',get note() { return tr('app.versionAndInstallationDetails'); }},
};
/**
 * Settings: one window with every place of the old Settings again, grouped
 * Application / Security / Connections / Workspace / About. Accounts, Channels,
 * MCP connections and Departments live only here. MCP connections, like Memory,
 * shows its places nested under its row. Places that are their own section
 * (Apps, Library) are jump rows that open it.
 * Permissions, Verification and Approval rules show the same components as Approvals.
 * In the signed-in window the places are the sidebar (the shell gives a slot;
 * Memory has its own sub-places); without a slot (signed out, tests) the same
 * places sit on the left of the page.
 */
export function AppSettings({ onOpenDeviceChat,onOpenChannelsStore,onOpenStore,onOpenTerminal, signedIn, preference, onTheme, onAccount, onAgents, client, aboutOnly = false, initialTab = 'general', initialMemoryPane = 'rules', sidebarSlot, active = true, onOpenMemory, onOpenChat, onOpenApps, onOpenTool, onOpenGenvr, onOpenVault, onApprovals, onBoard, onAgent, mcpOpenId, browserApp = false, browserAgentFocus = null }: { onOpenDeviceChat?:(id:string)=>void;onOpenChannelsStore?:()=>void;onOpenStore?: (local: 'claude-code' | 'codex') => void;onOpenTerminal?:()=>void; signedIn: boolean; preference: ThemePreference; onTheme: (v: ThemePreference) => void; onAccount: () => void; onAgents?: () => void; client?: SessionClient; aboutOnly?: boolean; initialTab?: SettingsTab; initialMemoryPane?: MemorySettingsPane; sidebarSlot?: HTMLElement | null; active?: boolean; onOpenMemory?: () => void; onOpenChat?: () => void; onOpenApps?: () => void; onOpenTool?: (tool: Tool) => void; onOpenGenvr?: () => void; onOpenVault?: () => void; onApprovals?: () => void; onBoard?: () => void; onAgent?: (id: string) => void; mcpOpenId?: string; browserApp?: boolean; browserAgentFocus?: string | null }) {
  // Share settings is off (owner, 2026-12-01): its old names open General instead.
  const named=(t:SettingsTab):Place=>t==='models'?'replies':t==='sharing'||t==='move'?'general':t==='connections'?'accounts':t;
  const [query,setQuery]=useState('');const search=useRef<HTMLInputElement>(null);
  const info=useAppInfo();const [tab,setTab]=useState<Place>(named(initialTab));
  const [pane,setPane]=useState<MemorySettingsPane>(initialMemoryPane);
  const [permAgent,setPermAgent]=useState<string|undefined>();
  const [mcpNav,setMcpNav]=useState<HTMLDivElement|null>(null);
  const [contentUpdates,setContentUpdates]=useState(false);
  useEffect(()=>{setTab(named(initialTab));},[initialTab]);useEffect(()=>{setPane(initialMemoryPane);},[initialMemoryPane]);
  const user=signedIn?client?.getSnapshot().user:undefined,owner=user?.role==='owner',live=signedIn&&!!client;
  const ownerOnly=(keys:Place[])=>owner?keys:[];
  // RC5: a dot on Backups while no recovery code opens the newest backups (or an agent asked for one).
  const [codeNeeded,setCodeNeeded]=useState(false);
  // QSL-01 Q11: a dot on Status while something needs the owner or a check failed.
  const [securityNeeds,setSecurityNeeds]=useState(false);
  useEffect(()=>{if(!active||!owner||!live)return;let gone=false;void readSecurityStatus(client!).then(s=>{if(!gone)setSecurityNeeds(statusNeedsOwner(s));});return()=>{gone=true;};},[active,owner,live,client,tab]);
  useEffect(()=>{if(!active||!owner||!live)return;let gone=false;void readRecoveryStatus(client!).then(s=>{if(!gone)setCodeNeeded(!!s&&(!s.current||s.asked));});return()=>{gone=true;};},[active,owner,live,client,tab]);
  const groups:{id:string;name:string;keys:Place[]}[]=live?[
    {id:'application',name:tr('app.application'),keys:['general','account','replies',...ownerOnly(['voice','avatar'])]},
    {id:'security',name:tr('app.security'),keys:[...ownerOnly(['status','permissions']),...(user?.role!=='guest'?['verification' as const]:[]),...ownerOnly(['approval-rules','vault']),'keys',...ownerOnly(['ssh-keys'])]},
    {id:'connections',name:tr('app.connections'),keys:ownerOnly(['accounts','channels','phone','computers',...(client?['mcp' as const]:[]),'memory'])},
    ...(owner&&browserApp?[{id:'apps',name:tr('app.apps'),keys:['browser' as const]}]:[]),
    {id:'workspace',name:tr('app.workspace'),keys:[...ownerOnly(['team','departments']),...(onOpenApps?['apps' as const]:[]),...(onOpenTool?ownerOnly(['library']):[])]},
    {id:'end',name:'',keys:[...ownerOnly(['backups','database']),'about']},
  ]:[{id:'application',name:tr('app.application'),keys:['general','account','replies']},{id:'end',name:'',keys:['about']}];
  const allowed=groups.flatMap(g=>g.keys);
  const active_:Place=aboutOnly?'about':allowed.includes(tab)?tab:'general';
  const q=query.trim().toLowerCase(),found=(p:Row)=>!q||`${p.label} ${p.words}`.toLowerCase().includes(q);
  const choose=(value:Place)=>{if(value==='apps'){onOpenApps?.();return;}if(value==='library'){onOpenTool?.(value);return;}setTab(value);};
  // ⌘F searches inside settings while this window is open.
  useEffect(()=>{if(!active||aboutOnly)return;const onKey=(e:KeyboardEvent)=>{if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='f'&&!document.querySelector('dialog[open]')&&!e.defaultPrevented){e.preventDefault();search.current?.focus();}};window.addEventListener('keydown',onKey);return()=>window.removeEventListener('keydown',onKey);},[active,aboutOnly]);
  const sidebar=<nav className="dk-sidebar settings-sidebar" aria-label={tr('app.settingsSections')}>
    <div className="dk-side-top"><label className="dk-search"><UiIcon name="search" size={13}/><input ref={search} type="search" aria-label={tr('app.searchSettings')} placeholder={tr('app.searchSettings')} value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==='Escape')setQuery('');}}/></label></div>
    {groups.map(group=>{const rows=group.keys.map(k=>ROWS[k]).filter(found);return rows.length?<div key={group.id} className="settings-nav-group">{group.name&&<p className="section-label dk-label">{group.name}</p>}{rows.map(t=><div key={t.value} className="dk-group"><button type="button" className="nav-item dk-place" title={t.jump?tr('app.open', { label: String(t.label) }):undefined} aria-current={active_===t.value?'page':undefined} aria-expanded={t.value==='memory'||t.value==='mcp'?active_===t.value:undefined} onClick={()=>choose(t.value)}><UiIcon name={t.icon} size={15}/><span className="dk-place-name">{t.label}</span>{t.value==='status'&&securityNeeds&&<span className="status-dot" role="img" aria-label={tr('security-status.stateNeedsYou')} title={tr('security-status.stateNeedsYou')}/>}{t.value==='backups'&&codeNeeded&&<span className="status-dot" role="img" aria-label={tr('settings-backups.rcNotMadeYet')} title={tr('settings-backups.rcNotMadeYet')}/>}{t.jump&&<UiIcon name="chevron" size={11}/>}</button>{t.value==='memory'&&active_==='memory'&&MEMORY_PANES.map(p=><button key={p.key} type="button" className="nav-item dk-place" data-nested aria-current={pane===p.key?'page':undefined} onClick={()=>setPane(p.key)}><span className="dk-place-name">{p.label}</span></button>)}{t.value==='mcp'&&active_==='mcp'&&<div ref={setMcpNav} className="mcp-settings-nav"/>}</div>)}</div>:null;})}
    {q&&!groups.some(g=>g.keys.some(k=>found(ROWS[k])))&&<p className="settings-search-empty">{trn('app.noSettingMatches', { trim: query.trim() })}</p>}
    {!signedIn&&<div className="settings-signin-note"><p>{tr('app.signInToSeeYour')}</p><button type="button" onClick={onAccount}>{tr('app.signIn')}</button></div>}
  </nav>;
  const label=aboutOnly?tr('app.aboutGirru'):active_==='memory'?tr('app.memoryPaneTitle', { pane: String(MEMORY_PANES.find(p=>p.key===pane)?.label??tr('app.settings')) }):ROWS[active_].label;
  const ownTitle=active_==='team'||active_==='memory'||active_==='computers'||active_==='mcp'||active_==='backups'||active_==='database'||active_==='phone';
  const signIn=(title:string,description:string)=><PreferenceGroup title={title}><PreferenceRow title={tr('app.signInRequired')} description={description} icon="contact"><button type="button" onClick={onAccount}>{tr('app.signIn')}</button></PreferenceRow></PreferenceGroup>;
  const page=<div id="settings-view-panel" aria-label={label} className="settings-content settings-st" data-pane={active_}><div className="preferences-page">
      {!ownTitle&&<header className="settings-page-head"><h2 className="settings-page-title">{label}</h2>{ROWS[active_].note&&<p className="settings-page-desc">{ROWS[active_].note}</p>}</header>}
      {active_==='general'&&<>
        <PreferenceGroup title={tr('app.appearance')}><div className="preference-row settings-theme-row"><div className="preference-label"><strong>{tr('app.theme')}</strong><small>{tr('app.useYourDeviceAppearanceOr')}</small></div>
          <div className="settings-themes" role="radiogroup" aria-label={tr('app.theme')}>{(['system','light','dark'] as const).map(v=><label key={v} className="settings-theme" data-theme-choice={v}><input type="radio" name="app-theme" value={v} checked={preference===v} onChange={()=>onTheme(v)} aria-label={v==='system'?tr('app.system'):v==='light'?tr('app.light'):tr('app.dark')}/><span className="settings-theme-picture" aria-hidden="true"/><span>{v==='system'?tr('app.system'):v==='light'?tr('app.light'):tr('app.dark')}</span></label>)}</div></div></PreferenceGroup>
        {live&&<FooterSettings client={client!}/>}
        {live&&owner&&<LiveWallpaperSettings client={client!}/>}
        {live&&<NoticeSettingsPanel client={client!}/>}
        {live&&<ChatNoticeSettings client={client!}/>}
        <PreferenceGroup title={tr('app.language')}><PreferenceRow title={tr('app.programLanguage')} description={tr('app.moreLanguagesComeLater')}><span className="preference-status">{tr('app.english')}</span></PreferenceRow></PreferenceGroup>
      </>}
      {active_==='account'&&(live?<><AccountSettings client={client!}/>{owner&&<ComputerAccountPart client={client!}/>}</>:signIn(tr('app.account'),tr('app.connectToManageAccount')))}
      {active_==='replies'&&(live&&owner?<ReplySettingsPage client={client!} onOpenStore={onOpenStore} onOpenTerminal={onOpenTerminal} onPermissions={()=>choose('permissions')}/>:signIn(tr('app.modelsAndReplies'),tr('app.connectToChooseReplyEngines')))}
      {active_==='move'&&owner&&<WorkspacePackSettings client={client!}/>}
      {active_==='voice'&&owner&&<VoiceSettings client={client!}/>}
      {active_==='avatar'&&owner&&<AvatarPage client={client!} onOpenChat={onOpenDeviceChat} onOpenGenvr={onOpenGenvr}/>}
      {active_==='permissions'&&owner&&<>
        <MindReachSettings client={client!}/>
        <AgentCommandsSwitch client={client!}/>
        <ScreenControlSwitch client={client!}/>
        <AgentPermissionsGrid client={client!} active={active} onAgent={id=>setPermAgent(id)}/>
        <h3 className="settings-sub-title">{tr('app.oneAgentSToolsAnd')}</h3>
        <PermissionsSettings client={client!} parts={['tools','memory']} agentId={permAgent} onApprovals={onApprovals??(()=>{})} onAccount={()=>setTab('account')} onAgent={onAgent}/>
      </>}
      {active_==='verification'&&live&&<SignInAndReviewers client={client!} onApprovals={onApprovals??(()=>{})} onBoard={onBoard??(()=>{})} onAgent={onAgent??(()=>onAgents?.())} onAccount={()=>setTab('account')}/>}
      {active_==='approval-rules'&&owner&&<ReviewerPoliciesSettings client={client!} onAccount={()=>setTab('account')}/>}
      {active_==='keys'&&live&&<SavedKeys client={client!} owner={owner} page/>}
      {active_==='ssh-keys'&&owner&&<SshKeysSettings client={client!} active={active}/>}
      {active_==='accounts'&&owner&&<ConnectionsSettings client={client!} onOpenGenvr={onOpenGenvr}/>}
      {active_==='browser'&&owner&&browserApp&&<BrowserSettings client={client!} focusAgent={browserAgentFocus} onPermissions={()=>setTab('permissions')}/>}
      {active_==='departments'&&owner&&<DepartmentsSettings client={client!} onAgent={onAgent}/>}
      {active_==='channels'&&owner&&<AgentConnectSettings client={client!} onOpenStore={onOpenChannelsStore}/>}
      {active_==='computers'&&owner&&<ComputerSettings client={client!} onApprovals={onApprovals}/>}
      {active_==='phone'&&owner&&<PhoneSettings client={client!} active={active}/>}
      {active_==='memory'&&owner&&<MemorySettings client={client!} pane={pane} onOpenMemory={onOpenMemory}/>}
      {active_==='mcp'&&owner&&<McpSection client={client!} active={active} nav={mcpNav} openId={mcpOpenId} onOpenAgents={onAgents}/>}
      {active_==='team'&&owner&&<TeamSettings client={client!} onBackups={()=>setTab('backups')}/>}
      {active_==='backups'&&owner&&<SettingsBackups client={client!} active={active}/>}
      {active_==='status'&&owner&&<SettingsStatus client={client!} onOpenPlace={p=>choose(p as Place)} onChanged={s=>setSecurityNeeds(statusNeedsOwner(s))}/>}
      {active_==='vault'&&owner&&<SettingsVault client={client!} onOpenVault={onOpenVault}/>}
      {active_==='database'&&owner&&<SettingsDatabase client={client!} active={active}/>}
      {active_==='about'&&<>
        <div className="settings-about-head"><span className="settings-about-mark" aria-hidden="true">G</span><div><strong>Girru</strong><small>{tr('app.version')} {info?.version??tr('app.developmentPreview')} · {info?(info.connection==='local'?tr('app.runsOnThisComputer'):tr('app.connectedInstallation')):tr('app.localBrowserPreview')}</small></div></div>
        {owner&&appUpdateBridge()?<AppUpdateSettings bridge={appUpdateBridge()!}/>:live&&owner?<UpdateSettings client={client!}/>:<PreferenceGroup title={tr('app.updates')}><PreferenceRow title={tr('app.manualUpdates')} description={tr('app.automaticUpdatesAreNotAvailable')} icon="refresh"><span className="preference-status">{tr('app.notAvailable')}</span></PreferenceRow></PreferenceGroup>}
        {live&&owner&&<PreferenceGroup title={tr('app.skillsAndSpecialties')}><PreferenceRow title={tr('app.contentUpdates')} description={tr('app.seeWhetherTheSkillsAnd')} icon="refresh"><button type="button" onClick={()=>setContentUpdates(true)}>{tr('app.check')}</button></PreferenceRow></PreferenceGroup>}
        {contentUpdates&&<SpecialtyUpdates client={client!} onClose={()=>setContentUpdates(false)} onApplied={()=>{}}/>}
        <PreferenceGroup title={tr('app.thisInstallation')} note={tr('app.theLogFolderAndThe')}><PreferenceRow title={tr('app.connection')} icon="link"><span className="preference-status">{info?(info.connection==='local'?tr('app.thisComputer'):tr('app.connectedInstallation2')):tr('app.localBrowserPreview2')}</span></PreferenceRow>
          {owner&&info?.connection==='local'&&typeof window!=='undefined'&&window.dproApp?.uninstall&&<PreferenceRow title={tr('app.uninstallGirru')} description={tr('app.asksWhetherToKeepOr')} icon="trash"><button type="button" onClick={()=>void window.dproApp?.uninstall?.()}>{tr('app.uninstallGirru2')}</button></PreferenceRow>}</PreferenceGroup>
      </>}
    </div>
    </div>;
  return <div className="app-settings settings-workspace page-ui" data-inline-sidebar={!sidebarSlot&&!aboutOnly?'true':undefined}>
    {!aboutOnly&&sidebarSlot&&active?createPortal(sidebar,sidebarSlot):null}
    {!aboutOnly&&!sidebarSlot&&sidebar}
    {page}
  </div>;
}

/** CP15: the owner's switch for agents running commands on this computer (in the chat's project folder; risky ones wait for Run). */
function AgentCommandsSwitch({client}:{client:SessionClient}){
 const [on,setOn]=useState<boolean|null>(null),[notice,setNotice]=useState('');
 useEffect(()=>{let live=true;void client.request({method:'GET',path:'/api/me/agent-commands'} as never).then(r=>{if(!live)return;if(r.status===200)setOn((r.body as {on?:boolean}).on===true);else{setOn(false);setNotice(r.status===403?tr('app.onlyTheOwnerCanChange'):tr('app.itsStateCouldNotBe'));}}).catch(()=>{if(live){setOn(false);setNotice(tr('app.itsStateCouldNotBe'));}});return()=>{live=false;};},[client]);
 if(on===null)return null;
 const change=(next:boolean)=>{setNotice('');void client.request({method:'PUT',path:'/api/me/agent-commands',body:{on:next}} as never).then(r=>{if(r.status===200)setOn(next);else setNotice(tr('app.itCouldNotBeSaved'));}).catch(()=>setNotice(tr('app.itCouldNotBeSaved')));};
 return <div className="phone-list" role="list"><div className="phone-row" role="listitem"><span className="phone-row-text"><b>{tr('app.agentsCanRunCommandsOn')}</b><small>{tr('app.inTheChatSProject')}</small></span><label className="switch"><input type="checkbox" checked={on} onChange={e=>change(e.target.checked)} aria-label={tr('app.agentsCanRunCommandsOn')}/><span aria-hidden="true"/></label>{notice&&<small role="status">{notice}</small>}</div></div>;
}
