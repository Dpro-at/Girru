export type AvatarSetError = 'offline' | 'store_unavailable' | 'file_mismatch' | 'too_large' | 'no_space' | 'too_old' | 'not_allowed' | 'genvr_missing' | 'not_found' | 'busy';
export type AvatarSetLicence = 'own-art' | 'CC0-1.0' | 'CC-BY-4.0' | 'private-preview';
export declare const AVATAR_SET_LICENCES: AvatarSetLicence[];
export type AvatarSetStyle = { id: string; name: string; thumb: string };
export type AvatarSetCharacter = { id: string; name: string; gender?: 'man' | 'woman'; thumb: string; styles: AvatarSetStyle[] };
export type AvatarSetOption = { id: string; character: string; style: string | null; size: number; clips: string[]; moves: { idle: string; walk: string; run: string } | null };
export type AvatarSet = {
  id: string; kind: 'avatar'; type: '3d-set'; name: string; summary: string; version: string; updated: string;
  owner: { id: string; name: string }; maker: string; license: AvatarSetLicence;
  source: { designer: string; url: string; license: string }; cover: string;
  abilities: { bodyMoves: boolean; expressions: boolean; mouth: boolean };
  characters: AvatarSetCharacter[]; options: AvatarSetOption[];
  installed?: { option: string; libraryId: string }[];
};
export type AvatarSetJob =
  | { state: 'downloading'; received: number; total: number }
  | { state: 'checking' } | { state: 'installing' } | { state: 'cancelled' }
  | { state: 'done'; libraryId: string; usedBy?: { agentId: string; previous: string | null } }
  | { state: 'failed'; code: AvatarSetError; message?: string };
export type AvatarSetFailure = { code: AvatarSetError; message?: string };
export declare const AVATAR_SETS_PATH: '/api/store/avatar-sets';
export declare const AVATAR_SET_OPTION_BYTES: number;
export declare const AVATAR_SET_PICTURE_BYTES: number;
export declare const AVATAR_SET_RESPONSE: number;
export declare const AVATAR_SET_ERRORS: AvatarSetError[];
export declare function avatarSetPath(set: string): string;
export declare function avatarSetPicturePath(set: string, picture: string): string;
export declare function avatarSetPreviewPath(set: string, option: string): string;
export declare function avatarSetInstallPath(set: string, option: string): string;
export declare function avatarSetJobPath(job: string): string;
export declare function avatarSetsRoute(path: string): boolean;
export declare function allowedAvatarSets(method: string, path: string, body?: unknown): boolean;
export declare function avatarSet(x: unknown): AvatarSet | null;
export declare function avatarSetsResponse(path: string, status: number, body: unknown): unknown;
