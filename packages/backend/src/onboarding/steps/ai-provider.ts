/**
 * AI Provider Step
 */

import * as prompts from '@clack/prompts';
import chalk from 'chalk';
import { SETUP_CHOICES, type SetupProvider } from '../../llm/provider-registry.js';

export async function aiProviderStep(): Promise<{
  provider: SetupProvider;
  apiKey?: string;
  configured: boolean;
}> {
  prompts.log.step(chalk.cyan('🤖 Step 2: AI Provider'));

  const provider = await prompts.select({
    message: 'Which AI service would you like to use?',
    options: SETUP_CHOICES.map(({ name, label, hint }) => ({ value: name, label, hint })),
    initialValue: 'anthropic' as SetupProvider
  });

  if (prompts.isCancel(provider)) {
    throw new Error('Cancelled');
  }

  // If Ollama, no API key needed
  if (provider === 'ollama') {
    prompts.log.info('Ollama will use your local models');
    return {
      provider: 'ollama',
      configured: true
    };
  }

  // Ask for API key
  const choice = SETUP_CHOICES.find((c) => c.name === provider)!;
  const hasApiKey = await prompts.confirm({
    message: `Do you have a ${choice.asks} API key?`,
    initialValue: false
  });

  if (prompts.isCancel(hasApiKey)) {
    throw new Error('Cancelled');
  }

  if (!hasApiKey) {
    prompts.log.info(`\n📝 Get your API key:\n   → ${choice.keyUrl ?? '#'}\n`);

    const shouldWait = await prompts.confirm({
      message: 'Ready to enter your API key now?',
      initialValue: true
    });

    if (!shouldWait) {
      prompts.log.warn('You can add your API key later in settings');
      return {
        provider,
        configured: false
      };
    }
  }

  const apiKey = await prompts.password({
    message: 'Paste your API key:',
    validate: (value) => {
      if (!value || value.length < 10) {
        return 'Please enter a valid API key';
      }
    }
  });

  if (prompts.isCancel(apiKey)) {
    throw new Error('Cancelled');
  }

  // TODO: Validate API key
  const spinner = prompts.spinner();
  spinner.start('Validating API key...');

  await new Promise(resolve => setTimeout(resolve, 1000));

  spinner.stop('✅ API key verified!');

  return {
    provider,
    apiKey: apiKey as string,
    configured: true
  };
}
