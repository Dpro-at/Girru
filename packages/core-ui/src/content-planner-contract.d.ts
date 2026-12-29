export function plannerRoute(path: string): boolean;
export function allowedPlanner(method: string, path: string, body?: unknown): boolean;
export function plannerResponse(status: number, body: unknown): Record<string, unknown>;
