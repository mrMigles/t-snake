import type { PlayerIdentity } from '@snake/shared';

export function createDevIdentity(name: string): PlayerIdentity {
  const displayName = safeText(name, 32);
  if (!displayName) throw new Error('Enter a development player name');
  const idPart = displayName.toLocaleLowerCase('en-US').replace(/[^a-z0-9_-]+/g, '-').replace(/^-|-$/g, '') ||
    Buffer.from(displayName).toString('base64url').slice(0, 24);
  return { id: `dev:${idPart}`, displayName };
}

function safeText(value: string, maxLength: number): string {
  return [...value]
    .filter((character) => character.charCodeAt(0) >= 32 && character.charCodeAt(0) !== 127)
    .join('')
    .trim()
    .slice(0, maxLength);
}
