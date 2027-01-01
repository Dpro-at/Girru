export type PathAccess = 'read' | 'edit';
export interface AgentPathRow { id: string; agentId: string; path: string; access: PathAccess; lasting: boolean; task: string; byMain: boolean; agentName?: string }
export interface AgentPathsView { main: boolean; own: { name: string; path: string }[]; paths: AgentPathRow[] }
export interface FileInUse { id: string; path: string; agentId: string; agentName: string; task: string; takenAt: string }
export const GIVEN_PATHS: string;
export const RESERVATIONS: string;
export function agentPathsTarget(path: string): { kind: 'given' | 'files' | 'file' | 'agent' | 'row'; agentId?: string; id?: string } | null;
export function allowedAgentPaths(method: string, path: string, body?: unknown): boolean;
export function agentPathsResponse(path: string, status: number, body: unknown): unknown;
