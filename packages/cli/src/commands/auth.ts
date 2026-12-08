/**
 * Login / Logout Commands
 *
 * `agent-player login` asks for email and password (hidden), signs in at the
 * backend and saves the session token in a private file (0600). The token is
 * never printed. `agent-player logout` ends the session at the backend and
 * removes that file.
 */

import chalk from 'chalk';
import { ApiClient } from '../utils/api-client.js';
import { clearSession, getBackendUrl, readSession, saveSession } from '../utils/auth-store.js';
import { ask, askHidden } from '../utils/prompt.js';
import { cliText } from '../utils/text.js';

export interface LoginDeps {
  ask?: (q: string) => Promise<string>;
  askHidden?: (q: string) => Promise<string>;
  log?: (msg: string) => void;
}

export async function loginCommand(
  options: { email?: string; url?: string } = {},
  deps: LoginDeps = {}
): Promise<boolean> {
  const log = deps.log ?? ((m: string) => console.log(m));
  const backendUrl = (options.url || getBackendUrl()).replace(/\/+$/, '');
  const client = new ApiClient(backendUrl);

  const email = (options.email || (await (deps.ask ?? ask)('Email: '))).trim();
  if (!email) {
    log(chalk.red(cliText('cli.emailIsRequired')));
    return false;
  }
  const password = await (deps.askHidden ?? askHidden)('Password: ');
  if (!password) {
    log(chalk.red(cliText('cli.passwordIsRequired')));
    return false;
  }

  try {
    const { token, user } = await client.login(email, password);
    const file = saveSession(token, backendUrl, email);
    const who = user?.username || user?.email || email;
    log(chalk.green(cliText('cli.signedInAsAt', { who: String(who), backendUrl: String(backendUrl) })));
    log(chalk.gray(cliText('cli.sessionSavedTo', { file: String(file) })));
    return true;
  } catch (err: any) {
    log(chalk.red(err?.message || cliText('cli.loginFailed')));
    return false;
  }
}

export async function logoutCommand(deps: { log?: (msg: string) => void } = {}): Promise<boolean> {
  const log = deps.log ?? ((m: string) => console.log(m));
  const session = readSession();
  if (!session) {
    log(chalk.gray(cliText('cli.notSignedIn')));
    return true;
  }

  let endedOnServer = true;
  try {
    await new ApiClient(session.backendUrl).logout();
  } catch (err: any) {
    // 401: the session had already ended. Otherwise the backend is unreachable;
    // the local token is still removed.
    endedOnServer = err?.status === 401;
    if (!endedOnServer) log(chalk.yellow(cliText('cli.couldNotEndTheSession', { message: String(err?.message) })));
  }

  clearSession();
  log(chalk.green(endedOnServer ? cliText('cli.signedOut') : cliText('cli.localSessionRemoved')));
  return true;
}
