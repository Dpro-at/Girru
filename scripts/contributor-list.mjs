// Only characters from this alphabet may enter README links and HTML attributes.
const alphabet = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-';

export function contributorList(rows) {
  const people = new Map();
  for (const row of rows) {
    if (row?.type !== 'User') continue;
    if (!Number.isSafeInteger(row.id) || row.id <= 0 ||
        typeof row.login !== 'string' || row.login.length < 1 || row.login.length > 39) {
      throw new Error('Invalid contributor identity');
    }
    let login = '';
    for (const char of row.login) {
      const index = alphabet.indexOf(char);
      if (index < 0) throw new Error('Invalid contributor login');
      login += alphabet[index];
    }
    const id = Number(row.id);
    if (!people.has(id)) people.set(id, { login, id });
  }
  return [...people.values()];
}
