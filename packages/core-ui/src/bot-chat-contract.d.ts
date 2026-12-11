export function botChatRoute(path: string): boolean;
export function allowedBotChat(method: string, path: string, body?: unknown): boolean;
export function botChatResponse(path: string, status: number, body: unknown): Record<string, unknown>;
