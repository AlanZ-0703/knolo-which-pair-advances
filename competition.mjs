// The grammar belongs to the fictional Juniper event, not to tennis in general.
function scoreTable(sheet) {
  const lines = sheet.trim().split(/\r?\n/);
  if (lines.length !== 8 || !lines[0].endsWith(' | FINAL'))
    throw Error('Need one final match sheet');
  const table = Object.fromEntries(
    ['A', 'B', 'C'].map((id) => [id, { wins: 0, won: 0, lost: 0, margin: 0 }]),
  );
  const played = new Set();
  for (const line of lines.slice(4, 7)) {
    const m = /^([ABC]) ([0-7])-([0-7]) ([ABC])$/.exec(line);
    if (!m) throw Error('Bad match row: ' + line);
    const [, left, a, b, right] = m;
    const encounter = [left, right].sort().join('');
    if (left === right || played.has(encounter)) throw Error('Invalid pairing');
    played.add(encounter);
    const high = Math.max(+a, +b),
      low = Math.min(+a, +b);
    if (!((high === 6 && low <= 4) || (high === 7 && [5, 6].includes(low))))
      throw Error('Unfinished or invalid set');
    for (const [team, won, lost] of [
      [left, +a, +b],
      [right, +b, +a],
    ]) {
      table[team].wins += Number(won > lost);
      table[team].won += won;
      table[team].lost += lost;
      table[team].margin += won - lost;
    }
  }
  return table;
}

export function decide({ entry, rules, scores }) {
  const table = scoreTable(scores);
  function leaders(field) {
    const max = Math.max(...Object.values(table).map((row) => row[field]));
    return Object.keys(table).filter((id) => table[id][field] === max);
  }
  const best = leaders('wins');
  if (best.length === 1) return { table, criterion: 'match wins', advances: best[0] };
  const clauses = [...(entry ?? '').matchAll(/^Edition: (.*)$/gm)].map((m) => m[1]);
  if (clauses.length !== 1 || !['GROSS', 'MARGIN'].includes(clauses[0])) {
    return {
      table,
      criterion: null,
      advances: null,
      reason: 'Registration needs a single known edition',
    };
  }
  const edition = clauses[0];
  const selected = rules.split(/\r?\n/).filter((s) => s.startsWith(edition + ' = '));
  if (selected.length !== 1) throw Error('Unresolved handbook clause');
  const criterion = selected[0].split(' = ')[1];
  const field = new Map([
    ['games won', 'won'],
    ['games won minus games lost', 'margin'],
  ]).get(criterion);
  if (!field) throw Error('Unsupported scoring metric');
  const finalists = leaders(field);
  return finalists.length === 1
    ? { table, criterion, advances: finalists[0] }
    : { table, criterion, advances: null, reason: 'Shared lead requires a desk decision' };
}
