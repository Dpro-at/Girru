export type WavInfo = { format: number; channels: number; rate: number; byteRate: number; align: number; bits: number; data: Uint8Array };
export function readWav(bytes: Uint8Array): WavInfo | null;
export function joinWav(list: Uint8Array[]): { bytes: Uint8Array; seconds: number } | null;
/** The WAV as it is when it fits maxBytes, else as 16 kHz 16-bit mono; null when unreadable. */
export function fitWav(bytes: Uint8Array, maxBytes: number): Uint8Array | null;
export function waveBars(seed: string, n?: number): number[];
