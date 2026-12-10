export function vaultRoute(path: string): boolean;
export function allowedVault(method: string, path: string, body?: unknown): boolean;
export function vaultResponse(path: string, status: number, body: unknown): Record<string, unknown>;
