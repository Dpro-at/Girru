/**
 * Onboard Command
 *
 * First-time setup happens in the web wizard: /setup creates the owner
 * account, then /onboarding (shown after the first sign-in) configures the
 * agent. The backend's old /api/onboarding/start route (a terminal wizard run
 * inside the server) has been removed, so this command points to the web
 * wizard instead of calling it.
 */

import chalk from 'chalk';
import { ApiClient } from '../utils/api-client.js';
import { getFrontendUrl } from '../utils/auth-store.js';
import { cliText } from '../utils/text.js';

export async function onboardCommand(deps: { log?: (msg: string) => void; client?: ApiClient } = {}): Promise<void> {
  const log = deps.log ?? ((m: string) => console.log(m));
  const client = deps.client ?? new ApiClient();
  const web = getFrontendUrl();

  const isRunning = await client.isBackendRunning();
  if (!isRunning) {
    log(chalk.yellow(cliText('cli.backendIsNotRunningAt', { getBaseUrl: String(client.getBaseUrl()) })));
    log(chalk.gray(cliText('cli.startItWithAgentPlayer')));
    return;
  }

  log(chalk.cyan(cliText('cli.onboardingRunsInTheWeb')));
  log(chalk.white(`  ${web}/onboarding`));
  log(chalk.gray(cliText('cli.onANewInstallationSetup', { web: String(web) })));
  log(chalk.gray(cliText('cli.thenUseAgentPlayerLogin')));
}
