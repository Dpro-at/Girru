/**
 * QSL-01 Q11: how this run keeps its root secrets, for the Security status page.
 * Set once at start by load-env after bootstrapSecrets; null = not known (tests, tools).
 */
export type SecretsCustody = 'keychain' | 'file';
let custody: SecretsCustody | null = null;
export function noteSecretsCustody(c: SecretsCustody): void { custody = c; }
export function secretsCustody(): SecretsCustody | null { return custody; }
