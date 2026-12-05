export const SPEECH_LANGUAGES: readonly string[];
export const SAMPLE_SENTENCES: Readonly<Record<string, string>>;
export function sampleSentence(language: string): string;
export function scriptOfLanguage(language: string): string | null;
export function detectLanguage(text: string, allowed?: readonly string[]): string | null;
export type SpeechPart = { text: string; language: string };
export function speechParts(text: string, options?: { fixed?: string; appLanguage?: string }): SpeechPart[];
export function unsupportedParts(parts: readonly SpeechPart[], supported: readonly string[]): string[];
