/**
 * Jobs Command
 */

import ora from 'ora';
import * as prompts from '@clack/prompts';
import { getApiClient } from '../utils/api-client.js';
import { success, error, header, createTable, formatDate } from '../utils/formatting.js';
import { cliText } from '../utils/text.js';

type JobAction = 'list' | 'create' | 'run' | 'delete';

export async function jobsCommand(action: JobAction, jobId?: string): Promise<void> {
  const client = getApiClient();

  const isRunning = await client.isBackendRunning();
  if (!isRunning) {
    error(cliText('cli.backendIsNotRunning'));
    return;
  }

  switch (action) {
    case 'list':
      await listJobs(client);
      break;

    case 'create':
      await createJob(client);
      break;

    case 'run':
      if (!jobId) {
        error(cliText('cli.pleaseProvideJobId'));
        return;
      }
      await runJob(client, jobId);
      break;

    case 'delete':
      if (!jobId) {
        error(cliText('cli.pleaseProvideJobId'));
        return;
      }
      await deleteJob(client, jobId);
      break;
  }
}

async function listJobs(client: any): Promise<void> {
  const spinner = ora('Loading jobs...').start();

  try {
    const jobs = await client.getJobs();
    spinner.succeed(cliText('cli.foundJobs', { length: String(jobs.length) }));

    if (jobs.length === 0) {
      console.log(cliText('cli.noJobsScheduled'));
      return;
    }

    header('Scheduled Jobs');

    const table = createTable(['Name', 'Schedule', 'Status', 'Last Run']);

    jobs.forEach((job: any) => {
      table.push([
        job.name,
        job.cronExpression || 'N/A',
        job.enabled ? '✓ Active' : '○ Inactive',
        job.lastExecutedAt ? formatDate(job.lastExecutedAt) : 'Never'
      ]);
    });

    console.log(table.toString());
    console.log();

  } catch (err: any) {
    spinner.fail(cliText('cli.failedToLoadJobs'));
    error(err.message);
  }
}

async function createJob(client: any): Promise<void> {
  const name = await prompts.text({
    message: cliText('cli.jobName'),
    placeholder: cliText('cli.dailyBackup')
  });

  if (prompts.isCancel(name)) return;

  const schedule = await prompts.text({
    message: cliText('cli.cronSchedule'),
    placeholder: '0 9 * * *'
  });

  if (prompts.isCancel(schedule)) return;

  const spinner = ora('Creating job...').start();

  try {
    await client.createJob({
      name,
      cronExpression: schedule,
      enabled: true,
      action: { type: 'custom', command: '' }
    });

    spinner.succeed(cliText('cli.jobCreated'));
  } catch (err: any) {
    spinner.fail(cliText('cli.failedToCreateJob'));
    error(err.message);
  }
}

async function runJob(client: any, id: string): Promise<void> {
  const spinner = ora('Running job...').start();

  try {
    await client.runJob(id);
    spinner.succeed(cliText('cli.jobExecuted'));
  } catch (err: any) {
    spinner.fail(cliText('cli.failedToRunJob'));
    error(err.message);
  }
}

async function deleteJob(client: any, id: string): Promise<void> {
  const spinner = ora('Deleting job...').start();

  try {
    await client.deleteJob(id);
    spinner.succeed(cliText('cli.jobDeleted'));
  } catch (err: any) {
    spinner.fail(cliText('cli.failedToDeleteJob'));
    error(err.message);
  }
}
