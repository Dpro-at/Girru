export const PROBLEM_REPORTS_PATH: string;
export function problemReportRoute(path: string): boolean;
export function allowedProblemReport(method: string, path: string, body?: unknown): boolean;
export function problemReportResponse(path: string, status: number, body: unknown): Record<string, unknown>;
