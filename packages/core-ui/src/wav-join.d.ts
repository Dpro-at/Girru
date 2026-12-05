export type WavInfo = { format: number; channels: number; rate: number; byteRate: number; align: number; bits: number; data: Uint8Array };
export function readWav(bytes: Uint8Array): WavInfo | null;
export function joinWav(list: Uint8Array[]): { bytes: Uint8Array; seconds: number } | null;
export function waveBars(seed: string, n?: number): number[];
