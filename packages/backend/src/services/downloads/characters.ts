/** The public gateway allows only pinned download paths. The R2 bucket stays private. */
/** The id stays: it is also the folder name on every computer that already has the characters. */
export const CHARACTER_PACK = 'girru-characters-2d';
export const CHARACTER_ZIP = {
  bytes: 112852221,
  sha256: 'cecd87d40391624a74354100eca3809527ed4dc5a4714068d24ea6951e1d31b4',
  kind: 'zip',
} as const;
/** Earlier versions of the file. They keep working until the new one is here. */
export const CHARACTER_ZIPS_BEFORE: readonly { bytes: number; sha256: string }[] = [
  { bytes: 38807522, sha256: 'aa2639eaaddfae01d555c81d85519e34bbb7a9836199ab9667d845a255a3ff82' }, // 1.0.0, 2D only
];
/** The 3D avatar sets inside the file: `sets/avatar-sets.json` and the files it names. */
export const CHARACTER_SETS = 'sets';

export function characterDownloads() {
  const host = 'girru-downloads.developers-748.workers.dev';
  return [{
    id: CHARACTER_PACK, name: 'Girru characters', publisher: 'Girru',
    summary: '302 animated 2D characters and two 3D sets: Dark wardrobe and Midnight.',
    group: 'characters', usedBy: ['Avatars'],
    licence: { id: 'own-art', words: '2D characters: Dpro GmbH permits use as a Girru avatar, all other rights reserved. The 3D sets Dark wardrobe and Midnight are open to everyone (CC0).' },
    file: { ...CHARACTER_ZIP, hosts: [host], url: `https://${host}/characters/girru-characters-1.1.0.zip` },
  }];
}
