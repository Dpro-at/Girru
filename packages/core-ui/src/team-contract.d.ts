export function teamRoute(path: string): boolean;
export function allowedTeam(method: string, path: string, body?: unknown): boolean;
export function teamResponse(path: string, status: number, body: unknown): unknown;
