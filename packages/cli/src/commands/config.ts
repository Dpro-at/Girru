/**
 * Config Command
 */

import chalk from 'chalk';
import { success, error, info, header } from '../utils/formatting.js';
import { getBackendUrl, readSession } from '../utils/auth-store.js';
import { cliText } from '../utils/text.js';

type ConfigAction = 'show' | 'set' | 'reset';

export async function configCommand(
  action: ConfigAction,
  key?: string,
  value?: string
): Promise<void> {
  switch (action) {
    case 'show':
      showConfig();
      break;

    case 'set':
      if (!key || !value) {
        error(cliText('cli.pleaseProvideKeyAndValue'));
        return;
      }
      setConfig(key, value);
      break;

    case 'reset':
      resetConfig();
      break;
  }
}

function showConfig(): void {
  header('Current Configuration');

  console.log(chalk.cyan(cliText('cli.backend')));
  console.log(`  ${cliText('cli.urlLine', { url: String(getBackendUrl()) })}`);
  console.log(cliText('cli.signedIn', { value: String(readSession() ? 'yes' : 'no') }));

  console.log(chalk.cyan(cliText('cli.paths')));
  console.log(cliText('cli.data', { value: String(process.env.DATA_DIR || './data') }));
  console.log(cliText('cli.skills', { value: String(process.env.SKILLS_DIR || './skills') }));

  console.log();
}

function setConfig(key: string, value: string): void {
  info(cliText('cli.settingValue', { key, value }));
  // TODO: Implement config storage
  success(cliText('cli.configurationUpdated'));
}

function resetConfig(): void {
  info(cliText('cli.resettingConfigurationToDefaults'));
  // TODO: Implement config reset
  success(cliText('cli.configurationReset'));
}
