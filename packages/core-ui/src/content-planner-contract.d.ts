export function plannerRoute(path: string): boolean;
export function allowedPlanner(method: string, path: string, body?: unknown): boolean;
export function plannerResponse(status: number, body: unknown): Record<string, unknown>;
export const PLANNER_PART_PATH: string;
export const PLANNER_PART_LIMIT: number;
export function rewriteRoute(path: string): boolean;
export function allowedRewrite(method: string, path: string, body?: unknown): boolean;
export function rewriteResponse(path: string, status: number, body: unknown): Record<string, unknown>;
