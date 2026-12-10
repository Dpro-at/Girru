export function securityStatusRoute(path: string): boolean;
export function allowedSecurityStatus(method: string, path: string, body?: unknown): boolean;
export function securityStatusResponse(path: string, status: number, body: unknown): Record<string, unknown>;
