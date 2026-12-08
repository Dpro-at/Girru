/**
 * Stop Command (INST-04)
 *
 * Stops the supervisor recorded in the pid file (it ends the backend and the
 * web UI). Never kills processes by name.
 */

import chalk from 'chalk';
import { findInstall, NOT_FOUND_MESSAGE, type InstallPaths } from '../utils/install-root.js';
import { stopRunning, type ProcessOps } from '../utils/runtime.js';
import { cliText } from '../utils/text.js';

export async function stopCommand(
  options: { force?: boolean } = {},
  deps: { paths?: InstallPaths | null; ops?: ProcessOps; log?: (m: string) => void; timeoutMs?: number; pollMs?: number } = {},
): Promise<number> {
  const log = deps.log ?? ((m: string) => console.log(m));
  const paths = deps.paths === undefined ? findInstall() : deps.paths;
  if (!paths) {
    log(chalk.red(NOT_FOUND_MESSAGE));
    return 1;
  }
  const result = await stopRunning(paths, { ops: deps.ops, force: options.force, timeoutMs: deps.timeoutMs, pollMs: deps.pollMs });
  switch (result.state) {
    case 'not-running':
      log(chalk.gray(cliText('cli.girruIsNotRunningNo')));
      return 0;
    case 'stale':
      log(chalk.gray(cliText('cli.girruIsNotRunningStale', { pid: String(result.pid) })));
      return 0;
    case 'stopped':
      log(chalk.green(cliText('cli.girruStopped')));
      return 0;
    default:
      log(chalk.red(cliText('cli.girruPidDidNotStop', { pid: String(result.pid) })));
      return 1;
  }
}
