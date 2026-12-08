import { useState, type ReactNode } from 'react';
import { ConnectSheet } from './ConnectSheet';
import { useAppNavigation, useAppTheme } from './app-navigation';
import { SetupSteps } from './FirstRunSetup';
import { SetupRoad } from './ComputerStart';
import { LanguageScope, useI18n } from './i18n';
/**
 * SIGNIN-01 (D-ONE-SIGNIN): signed out is the "Set up Girru" window itself. One card, no welcome page,
 * no sidebar, no Settings and no footer: nothing private shows before sign-in (CH11). A new owner sees the
 * setup steps with Account first; the steps after it (files, AI tools, team, phone) follow once signed in.
 * `blocking` (recovery codes) keeps the same window; the codes must be dealt with before anything else.
 */
export function PublicShell({ children, steps = false, road = false, blocking = false }: { children: ReactNode; steps?: boolean; road?: boolean; blocking?: boolean }) {
  const { t } = useI18n();
  const appearance = useAppTheme();
  // The program menu may ask for Settings or Account while signed out: sign-in comes first, so stay here.
  // File › Connect to an Existing Girru… still works here (SIGNIN-01 D5).
  const [connect, setConnect] = useState(false);
  useAppNavigation(destination => { if (destination === 'connect') setConnect(true); });
  return <div className="shell app-shell first-run-shell public-shell" data-theme={appearance.theme} data-blocking={blocking || undefined} lang="en" dir="ltr">
    <main className="first-run-setup sign-in-window" aria-label={steps ? t('signin.windowSetUp') : t('signin.windowSignIn')}>
      {steps && (road ? <SetupRoad at={1}/> : <SetupSteps current="Account"/>)}
      <LanguageScope>{children}</LanguageScope>
    </main>
    {connect && <ConnectSheet onClose={() => setConnect(false)}/>}
  </div>;
}
