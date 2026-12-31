export const CHAT_VOICE_PATH: string;
export function allowedChatVoice(method:string,path:string,body?:unknown):boolean;
export function chatVoiceResponse(status:number,body:unknown):unknown;
export const MAX_ENCODE_BASE64: number;
export const MAX_SPEECH_BYTES: number;

export function voiceTurnKey(turn:{role:string;runId:string|null;key:string}):string;

export function takeVoiceReply(turn:{role:string;status:string;runId:string|null;key:string},seen:Set<string>,pending:Set<string>,enabled:boolean):boolean;
