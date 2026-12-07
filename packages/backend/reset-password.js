/**
 * Disabled: this script once set a password written in the source and took the new
 * password on the command line (shell history). Use the safe script instead:
 *
 *   node reset-owner-password.mjs [email]
 *
 * It asks for the password at a hidden prompt, never prints it, refuses published
 * defaults and signs out every session of the account.
 */
console.error('This script is disabled. Use: node reset-owner-password.mjs [email]');
process.exit(1);
