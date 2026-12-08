/**
 * Skills Command
 *
 * Manage skills
 */

import ora from 'ora';
import chalk from 'chalk';
import { getApiClient } from '../utils/api-client.js';
import { success, error, header, createTable, formatDate } from '../utils/formatting.js';
import { cliText } from '../utils/text.js';

type SkillAction = 'list' | 'install' | 'remove' | 'enable' | 'disable';

export async function skillsCommand(
  action: SkillAction,
  skillName?: string
): Promise<void> {
  const client = getApiClient();

  // Check if backend is running
  const isRunning = await client.isBackendRunning();
  if (!isRunning) {
    error(cliText('cli.backendIsNotRunning'));
    console.log(chalk.gray(cliText('cli.runAgentPlayerStartFirst')));
    return;
  }

  switch (action) {
    case 'list':
      await listSkills(client);
      break;

    case 'install':
      if (!skillName) {
        error(cliText('cli.pleaseProvideSkillName'));
        return;
      }
      await installSkill(client, skillName);
      break;

    case 'remove':
      if (!skillName) {
        error(cliText('cli.pleaseProvideSkillName'));
        return;
      }
      await removeSkill(client, skillName);
      break;

    case 'enable':
      if (!skillName) {
        error(cliText('cli.pleaseProvideSkillName'));
        return;
      }
      await enableSkill(client, skillName);
      break;

    case 'disable':
      if (!skillName) {
        error(cliText('cli.pleaseProvideSkillName'));
        return;
      }
      await disableSkill(client, skillName);
      break;
  }
}

async function listSkills(client: any): Promise<void> {
  console.log(cliText('cli.loadingSkills'));

  try {
    const skills = await client.getSkills();
    console.log(cliText('cli.foundSkills', { length: String(skills.length) }));

    if (skills.length === 0) {
      console.log(cliText('cli.noSkillsInstalled'));
      return;
    }

    skills.forEach((skill: any, i: number) => {
      console.log(`${i + 1}. ${skill.name}`);
      console.log(cliText('cli.version', { value: String(skill.version || '1.0.0') }));
      console.log(cliText('cli.status', { value: String(skill.enabled ? '✓ Enabled' : '○ Disabled') }));
      console.log();
    });

  } catch (err: any) {
    console.error(cliText('cli.failedToLoadSkills'), err.message);
  }
}

async function installSkill(client: any, name: string): Promise<void> {
  const spinner = ora(`Installing ${name}...`).start();

  try {
    await client.installSkill(name);
    spinner.succeed(cliText('cli.installed', { name: String(name) }));
  } catch (err: any) {
    spinner.fail(cliText('cli.failedToInstall', { name: String(name) }));
    error(err.message);
  }
}

async function removeSkill(client: any, name: string): Promise<void> {
  const spinner = ora(`Removing ${name}...`).start();

  try {
    const skills = await client.getSkills();
    const skill = skills.find((s: any) => s.name === name);

    if (!skill) {
      spinner.fail(cliText('cli.skillNotFound', { name: String(name) }));
      return;
    }

    await client.removeSkill(skill.id);
    spinner.succeed(cliText('cli.removed', { name: String(name) }));
  } catch (err: any) {
    spinner.fail(cliText('cli.failedToRemove', { name: String(name) }));
    error(err.message);
  }
}

async function enableSkill(client: any, name: string): Promise<void> {
  const spinner = ora(`Enabling ${name}...`).start();

  try {
    const skills = await client.getSkills();
    const skill = skills.find((s: any) => s.name === name);

    if (!skill) {
      spinner.fail(cliText('cli.skillNotFound', { name: String(name) }));
      return;
    }

    await client.updateSkill(skill.id, { enabled: true });
    spinner.succeed(cliText('cli.enabled', { name: String(name) }));
  } catch (err: any) {
    spinner.fail(cliText('cli.failedToEnable', { name: String(name) }));
    error(err.message);
  }
}

async function disableSkill(client: any, name: string): Promise<void> {
  const spinner = ora(`Disabling ${name}...`).start();

  try {
    const skills = await client.getSkills();
    const skill = skills.find((s: any) => s.name === name);

    if (!skill) {
      spinner.fail(cliText('cli.skillNotFound', { name: String(name) }));
      return;
    }

    await client.updateSkill(skill.id, { enabled: false });
    spinner.succeed(cliText('cli.disabled', { name: String(name) }));
  } catch (err: any) {
    spinner.fail(cliText('cli.failedToDisable', { name: String(name) }));
    error(err.message);
  }
}
