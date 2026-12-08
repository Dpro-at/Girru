#!/usr/bin/env node
/**
 * Girru CLI
 *
 * Simple and user-friendly command-line interface
 * 20 essential commands
 */

import { Command } from 'commander';
import chalk from 'chalk';
import { cliText } from './utils/text.js';

// Commands are loaded on demand, so a command whose optional packages are
// missing (e.g. table output) does not break start/stop/status/doctor.
const load_startCommand = async () => (await import('./commands/start.js')).startCommand;
const load_stopCommand = async () => (await import('./commands/stop.js')).stopCommand;
const load_statusCommand = async () => (await import('./commands/status.js')).statusCommand;
const load_chatCommand = async () => (await import('./commands/chat.js')).chatCommand;
const load_skillsCommand = async () => (await import('./commands/skills.js')).skillsCommand;
const load_channelsCommand = async () => (await import('./commands/channels.js')).channelsCommand;
const load_jobsCommand = async () => (await import('./commands/jobs.js')).jobsCommand;
const load_configCommand = async () => (await import('./commands/config.js')).configCommand;
const load_doctorCommand = async () => (await import('./commands/doctor.js')).doctorCommand;
const load_onboardCommand = async () => (await import('./commands/onboard.js')).onboardCommand;
const load_loginCommand = async () => (await import('./commands/auth.js')).loginCommand;
const load_logoutCommand = async () => (await import('./commands/auth.js')).logoutCommand;
const load_setupCommand = async () => (await import('./commands/setup.js')).setupCommand;
const load_servicePrintCommand = async () => (await import('./commands/service.js')).servicePrintCommand;
const load_importCommand = async () => (await import('./commands/import.js')).importCommand;
const load_updateCommand = async () => (await import('./commands/update.js')).updateCommand;
const load_uninstallCommand = async () => (await import('./commands/uninstall.js')).uninstallCommand;

const program = new Command();

program
  .name('agent-player')
  .description(cliText('cli.girruYourPersonalAiAssistant'))
  .version('0.1.0');

// Essential Commands
program
  .command('onboard')
  .description(cliText('cli.firstTimeSetupOpensThe'))
  .action(async () => (await load_onboardCommand())());

program
  .command('login')
  .description(cliText('cli.signInToTheBackend'))
  .option('-e, --email <email>', cliText('cli.accountEmail'))
  .option('-u, --url <url>', cliText('cli.backendUrlDefaultHttp127'))
  .action(async (options: { email?: string; url?: string }) => {
    const ok = await (await load_loginCommand())(options);
    if (!ok) process.exitCode = 1;
  });

program
  .command('logout')
  .description(cliText('cli.signOutAndRemoveThe'))
  .action(async () => {
    await (await load_logoutCommand())();
  });

program
  .command('setup')
  .description(cliText('cli.prepareThisInstallDataFolders'))
  .action(async () => {
    process.exitCode = (await load_setupCommand())();
  });

program
  .command('start')
  .description(cliText('cli.startTheBackendAndWeb'))
  .option('-d, --daemon', cliText('cli.runInTheBackgroundLog'))
  .option('--dev', cliText('cli.runFromSourceNoBuild'))
  .action(async (options: { daemon?: boolean; dev?: boolean }) => {
    process.exitCode = await (await load_startCommand())(options);
  });

program
  .command('stop')
  .description(cliText('cli.stopTheBackendAndWeb'))
  .option('--force', cliText('cli.sendSigkillInsteadOfSigterm'))
  .action(async (options: { force?: boolean }) => {
    process.exitCode = await (await load_stopCommand())(options);
  });

program
  .command('status')
  .description(cliText('cli.showWhetherTheBackendAnd'))
  .option('--json', cliText('cli.machineReadableOutput'))
  .action(async (options: { json?: boolean }) => {
    process.exitCode = await (await load_statusCommand())(options);
  });

const service = program
  .command('service')
  .description(cliText('cli.backgroundServiceLaunchdSystemdUser'));

service
  .command('print')
  .description(cliText('cli.printALaunchdPlistMacos'))
  .option('--platform <name>', cliText('cli.macosOrLinuxDefaultThis'))
  .action(async (options: { platform?: string }) => {
    process.exitCode = (await load_servicePrintCommand())(options);
  });

program
  .command('chat')
  .description(cliText('cli.quickChatWithYourAgent'))
  .argument('[message]', cliText('cli.messageToSend'))
  .action(async (message?: string) => (await load_chatCommand())(message));

program
  .command('import')
  .description(cliText('cli.safelyImportSelectedMarkdownText'))
  .argument('[files...]', cliText('cli.filesToImportOnlyThese'))
  .option('--from <source>', cliText('cli.whereTheFilesComeFrom'))
  .option('--drawer <drawer>', cliText('cli.putEveryItemInThis', { slug: '<slug>' }))
  .option('--dry-run', cliText('cli.showTheRedactedPreviewSummary'))
  .option('-r, --recursive', cliText('cli.alsoReadTextFilesInside'))
  .option('-y, --yes', cliText('cli.doNotAskForConfirmation'))
  .option('--redact-emails', cliText('cli.alsoRedactEMailAddresses'))
  .option('--redact-phones', cliText('cli.alsoRedactPhoneNumbersDefault'))
  .option('--rollback <batch>', cliText('cli.undoAnImportDiscardIts'))
  .addHelpText('after', `
Only the files you name are read; nothing in ~/.claude, ~/.codex or other folders is searched.
  claude-code  e.g. a CLAUDE.md or memory .md file you choose
  codex        e.g. an AGENTS.md you choose
  chatgpt      readable export documents (.md/.txt); conversations.json comes in a later release`)
  .action(async (files: string[], options: any) => {
    process.exitCode = await (await load_importCommand())(files, options);
  });

program
  .command('update')
  .description(cliText('cli.updateAGitCheckoutInstall'))
  .option('--to <ref>', cliText('cli.targetRefAlreadyPresentLocally'))
  .option('--fetch', cliText('cli.downloadFromTheRemoteFirst'))
  .option('--stop', cliText('cli.stopARunningGirruFirst'))
  .addHelpText('after', `
Backups go to packages/backend/.data/backups/update-<time>/ (0700, files 0600) and are never deleted.
Without --fetch nothing is downloaded.`)
  .action(async (options: { to?: string; fetch?: boolean; stop?: boolean }) => {
    process.exitCode = await (await load_updateCommand())(options);
  });

program
  .command('uninstall')
  .description(cliText('cli.removeTheServiceUnitRun'))
  .option('--dry-run', cliText('cli.onlyListWhatWouldBe'))
  .option('--apply', cliText('cli.reallyRemoveTheListedItems'))
  .option('--delete-data', cliText('cli.alsoDeleteDataDatabasesSecrets'))
  .option('--stop', cliText('cli.stopARunningGirruFirst2'))
  .action(async (options: { dryRun?: boolean; apply?: boolean; deleteData?: boolean; stop?: boolean }) => {
    process.exitCode = await (await load_uninstallCommand())(options);
  });

program
  .command('doctor')
  .description(cliText('cli.checkTheInstallLocalOnly'))
  .option('--fix', cliText('cli.applySafeLocalFixesChmod'))
  .option('--json', cliText('cli.machineReadableOutput'))
  .action(async (options: { fix?: boolean; json?: boolean }) => {
    process.exitCode = await (await load_doctorCommand())(options);
  });

// Skills Management
const skills = program
  .command('skills')
  .description(cliText('cli.manageSkills'));

skills
  .command('list')
  .description(cliText('cli.listInstalledSkills'))
  .action(async () => {
    await (await load_skillsCommand())('list');
  });

skills
  .command('install <name>')
  .description(cliText('cli.installASkill'))
  .action(async (name: string) => {
    await (await load_skillsCommand())('install', name);
  });

skills
  .command('remove <name>')
  .description(cliText('cli.removeASkill'))
  .action(async (name: string) => {
    await (await load_skillsCommand())('remove', name);
  });

skills
  .command('enable <name>')
  .description(cliText('cli.enableASkill'))
  .action(async (name: string) => {
    await (await load_skillsCommand())('enable', name);
  });

skills
  .command('disable <name>')
  .description(cliText('cli.disableASkill'))
  .action(async (name: string) => {
    await (await load_skillsCommand())('disable', name);
  });

// Channels Management
const channels = program
  .command('channels')
  .description(cliText('cli.manageMessagingChannels'));

channels
  .command('list')
  .description(cliText('cli.listAllChannels'))
  .action(async () => {
    await (await load_channelsCommand())('list');
  });

channels
  .command('connect <id>')
  .description(cliText('cli.connectAChannel'))
  .action(async (id: string) => {
    await (await load_channelsCommand())('connect', id);
  });

channels
  .command('disconnect <id>')
  .description(cliText('cli.disconnectAChannel'))
  .action(async (id: string) => {
    await (await load_channelsCommand())('disconnect', id);
  });

channels
  .command('status')
  .description(cliText('cli.showChannelsStatus'))
  .action(async () => {
    await (await load_channelsCommand())('status');
  });

// Jobs Management
const jobs = program
  .command('jobs')
  .description(cliText('cli.manageScheduledJobs'));

jobs
  .command('list')
  .description(cliText('cli.listAllJobs'))
  .action(async () => {
    await (await load_jobsCommand())('list');
  });

jobs
  .command('create')
  .description(cliText('cli.createANewJob'))
  .action(async () => {
    await (await load_jobsCommand())('create');
  });

jobs
  .command('run <id>')
  .description(cliText('cli.runAJobNow'))
  .action(async (id: string) => {
    await (await load_jobsCommand())('run', id);
  });

jobs
  .command('delete <id>')
  .description(cliText('cli.deleteAJob'))
  .action(async (id: string) => {
    await (await load_jobsCommand())('delete', id);
  });

// Configuration
const config = program
  .command('config')
  .description(cliText('cli.manageConfiguration'));

config
  .command('show')
  .description(cliText('cli.showCurrentConfig'))
  .action(async () => {
    await (await load_configCommand())('show');
  });

config
  .command('set <key> <value>')
  .description(cliText('cli.setConfigValue'))
  .action(async (key: string, value: string) => {
    await (await load_configCommand())('set', key, value);
  });

config
  .command('reset')
  .description(cliText('cli.resetToDefaults'))
  .action(async () => {
    await (await load_configCommand())('reset');
  });

// Error handling
program.exitOverride();

try {
  await program.parseAsync();
} catch (err: any) {
  if (err.code === 'commander.helpDisplayed') {
    process.exit(0);
  } else if (err.code === 'commander.unknownCommand') {
    console.error(chalk.red(cliText('cli.unknownCommand', { message: String(err.message) })));
    console.log(chalk.gray(cliText('cli.runAgentPlayerHelpFor')));
    process.exit(1);
  } else {
    console.error(chalk.red(cliText('cli.error', { message: String(err.message) })));
    process.exit(1);
  }
}
