export const CHAT_VOICE_PATH = '/api/chat/voice';
const object = v => !!v && typeof v === 'object' && !Array.isArray(v);
const jobId=v=>typeof v==='string'&&/^[a-f0-9-]{36}$/.test(v);
const uuid = v => typeof v === 'string' && /^[a-z0-9-]{1,80}$/.test(v);
export function allowedChatVoice(method, path, body) {
 if (path !== CHAT_VOICE_PATH) return false;
 if (method === 'GET') return body === undefined;
 if (method !== 'POST' || !object(body)) return false;
 const keys = Object.keys(body).sort().join(',');
 // VOICE-DIALECTS-01: a sample may name the dialect to speak in ('' = the model's own).
 if (body.action === 'speak') return (keys === 'action,language,text,voiceId' || keys === 'action,dialect,language,text,voiceId' && typeof body.dialect === 'string' && /^(|[a-z]{2}(-[a-z]{2})?)$/.test(body.dialect)) && /^[a-z]{2}$/.test(body.language) && uuid(body.voiceId) && typeof body.text === 'string' && !!body.text.trim() && body.text.length <= 600;
 if (body.action === 'encode') return keys === 'action,audio' && typeof body.audio === 'string' && body.audio.length > 0 && body.audio.length <= MAX_ENCODE_BASE64 && /^[A-Za-z0-9+/]*={0,2}$/.test(body.audio);
 return ['job','cancel'].includes(body.action) && keys === 'action,id' && jobId(body.id);
}
/** The largest spoken piece (WAV) one job may return: the same limit the voice engines keep. */
export const MAX_SPEECH_BYTES = 8 * 1024 * 1024;
const MAX_SPEECH_BASE64 = Math.ceil(MAX_SPEECH_BYTES / 3) * 4;
/** CHAT-VOICE-01: a spoken answer (WAV, at most 6 MB) turned into a voice note for a channel. */
export const MAX_ENCODE_BASE64 = Math.ceil(6 * 1024 * 1024 / 3) * 4;
export function chatVoiceResponse(status, body) {
 if (!object(body)) return {};
 if (status !== 200) return { code: ['voice_busy','voice_unavailable','voice_failed','forbidden','invalid_input'].includes(body.code) ? body.code : 'voice_failed' };
 if (Array.isArray(body.voices)) return { available: body.available === true, languages:Array.isArray(body.languages)?body.languages.filter(v=>typeof v==='string'&&/^[a-z]{2}$/.test(v)).slice(0,32):['ar','en'], selectedVoiceId:uuid(body.selectedVoiceId)?body.selectedVoiceId:'',readAloud:body.readAloud===true,microphone:typeof body.microphone==='string'&&/^[A-Za-z0-9+/=_-]{0,256}$/.test(body.microphone)?body.microphone:'',language:typeof body.language==='string'?body.language:'auto', voices: body.voices.filter(v => object(v) && uuid(v.id) && typeof v.name === 'string' && typeof v.language==='string'&&/^[a-z]{2}$/.test(v.language)).slice(0,100).map(v => ({ id:v.id, name:v.name.slice(0,80), language:v.language })) };
 if (body.type === 'audio/ogg' && typeof body.note === 'string' && body.note.length > 0 && body.note.length <= MAX_ENCODE_BASE64 && /^[A-Za-z0-9+/]*={0,2}$/.test(body.note)) return { type: 'audio/ogg', note: body.note };
 // A piece over the limit is reported as too long, never as "done" without its sound.
 if (jobId(body.id) && (body.status === 'done' && typeof body.audio === 'string' && body.audio.length > MAX_SPEECH_BASE64 || body.status === 'failed' && body.code === 'voice_too_long')) return { id:body.id, status:'failed', code:'voice_too_long' };
 if (jobId(body.id) && ['working','done','failed','cancelled'].includes(body.status)) return { id:body.id, status:body.status, ...(body.status === 'done' && typeof body.audio === 'string' && /^[A-Za-z0-9+/]*={0,2}$/.test(body.audio) ? {audio:body.audio} : {}) };
 return {};
}

export const voiceTurnKey = turn => `${turn.role}:${turn.runId || turn.key}`;

/** Only a newly observed live reply may become speech; loading history is silent. */
export function takeVoiceReply(turn,seen,pending,enabled){
 const key=voiceTurnKey(turn);
 if(turn.role!=='assistant')return false;
 if(turn.status==='running'){if(enabled&&!seen.has(key))pending.add(key);return false;}
 if(seen.has(key))return false;
 seen.add(key);const started=pending.delete(key);
 return enabled&&started&&turn.status==='complete';
}
