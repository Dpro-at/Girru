/** The public gateway serves only this immutable archive. The R2 bucket stays private. */
export const CHARACTER_PACK = 'girru-characters-2d';
export const CHARACTER_ZIP = {
  bytes: 38807522,
  sha256: 'aa2639eaaddfae01d555c81d85519e34bbb7a9836199ab9667d845a255a3ff82',
  kind: 'zip',
} as const;

export function characterDownloads() {
  const host = 'girru-downloads.developers-748.workers.dev';
  return [{
    id: CHARACTER_PACK, name: 'Girru 2D characters', publisher: 'Girru',
    summary: '302 animated characters including Shapes, Stick Figures, ASCII Souls, Rin and Maple.',
    group: 'characters', usedBy: ['Avatars'],
    licence: { id: 'own-art', words: 'Dpro GmbH permits use as a Girru avatar. All other rights reserved.' },
    file: { ...CHARACTER_ZIP, hosts: [host], url: `https://${host}/characters/${CHARACTER_PACK}-1.0.0.zip` },
  }];
}
