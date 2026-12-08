/**
 * Uninstall Command (INST-12)
 *
 * `agent-player uninstall [--apply] [--delete-data] [--stop]`. A dry run by
 * default: it lists what would be removed and what is kept. --apply removes
 * the listed items. Data is kept unless --delete-data is given and the owner
 * types `DELETE MY DATA`. See utils/uninstall.ts.
 */

import chalk from 'chalk';
import os from 'os';
import { getConfigDir } from '../utils/auth-store.js';
import { findInstall, NOT_FOUND_MESSAGE, type InstallPaths } from '../utils/install-root.js';
import { ask } from '../utils/prompt.js';
import { lockFilePath, lockIsLive, readLock, realProcessOps, stopRunning, type ProcessOps } from '../utils/runtime.js';
import { applyUninstall, DELETE_DATA_CONFIRMATION, planUninstall, type PlanItem } from '../utils/uninstall.js';
import { cliText } from '../utils/text.js';

export interface UninstallOptions {
  apply?: boolean;
  dryRun?: boolean;
  deleteData?: boolean;
  stop?: boolean;
}

export interface UninstallDeps {
  paths?: InstallPaths | null;
  home?: string;
  configDir?: string;
  ops?: ProcessOps;
  ask?: (question: string) => Promise<string>;
  log?: (m: string) => void;
  stopTimeoutMs?: number;
}

const line = (i: PlanItem) => `  ${i.kind.padEnd(10)} ${i.path}${i.type === 'dir' ? '/' : ''}${i.note ? chalk.gray(`  (${i.note})`) : ''}`;

export async function uninstallCommand(options: UninstallOptions = {}, deps: UninstallDeps = {}): Promise<number> {
  const log = deps.log ?? ((m: string) => console.log(m));
  const paths = deps.paths === undefined ? findInstall() : deps.paths;
  if (!paths) {
    log(chalk.red(NOT_FOUND_MESSAGE));
    return 1;
  }
  const home = deps.home ?? os.homedir();
  const configDir = deps.configDir ?? getConfigDir();
  const ops = deps.ops ?? realProcessOps;
  const apply = !!options.apply && !options.dryRun;

  const lock = readLock(lockFilePath(paths));
  if (lockIsLive(lock, ops)) {
    if (!(apply && options.stop)) {
      const msg = `Girru is running (pid ${lock!.pid}).`;
      if (apply) {
        log(chalk.red(cliText('cli.stopItFirstOrPass', { msg: String(msg) })));
        return 1;
      }
      log(chalk.yellow(cliText('cli.itMustBeStoppedBefore', { msg: String(msg) })));
    } else {
      const r = await stopRunning(paths, { ops, timeoutMs: deps.stopTimeoutMs });
      if (r.state === 'timeout') {
        log(chalk.red(cliText('cli.girruPidDidNotStop2', { pid: String(r.pid) })));
        return 1;
      }
      log(cliText('cli.stoppedTheRunningGirru'));
    }
  }

  const plan = planUninstall(paths, { home, configDir, deleteData: !!options.deleteData });
  log(chalk.bold(cliText('cli.girruUninstall', { root: String(paths.root), value: String(apply ? '' : ' (dry run: nothing is removed)') })));
  log(apply ? cliText('cli.removing') : cliText('cli.wouldRemove'));
  log(plan.remove.length ? plan.remove.map(line).join('\n') : '  (nothing)');
  log(cliText('cli.kept'));
  log(plan.keep.length ? plan.keep.map(line).join('\n') : '  (nothing)');
  log(cliText('cli.source', { root: String(paths.root), gray: String(chalk.gray('(the app folder is never removed; delete it yourself if you want)')) }));
  if (plan.hints.length) log(cliText('cli.unloadTheServiceBeforeRemoving', { join: String(plan.hints.join('  |  ')) }));

  if (!apply) {
    log(chalk.gray(cliText('cli.itemSWouldBeRemoved', { length: String(plan.remove.length), value: String(options.deleteData ? '' : '; add --delete-data to also remove your data') })));
    return 0;
  }

  if (options.deleteData) {
    log(chalk.red(cliText('cli.thisPermanentlyDeletesYourDatabases')));
    const answer = await (deps.ask ?? ask)(`Type ${DELETE_DATA_CONFIRMATION} to confirm: `);
    if (answer.trim() !== DELETE_DATA_CONFIRMATION) {
      log(chalk.yellow(cliText('cli.confirmationDidNotMatchNothing')));
      return 1;
    }
  }

  const result = applyUninstall(plan, { root: paths.root, home, configDir });
  for (const f of result.failed) log(chalk.red(cliText('cli.notRemoved', { path: String(f.path), error: String(f.error) })));
  log(result.failed.length
    ? cliText('cli.itemsRemovedSomeFailed', { removed: String(result.removed), failed: String(result.failed.length) })
    : cliText('cli.itemsRemoved', { removed: String(result.removed) }));
  return result.failed.length ? 1 : 0;
}
