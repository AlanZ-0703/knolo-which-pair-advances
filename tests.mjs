import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decide } from './competition.mjs';
const get = (name) =>
  readFileSync(new URL('./source/' + name + '.txt', import.meta.url), 'utf8').replaceAll(
    '\r\n',
    '\n',
  );
const scores = get('scores'),
  rules = get('rules'),
  gross = get('entry-gross'),
  margin = get('entry-margin');
const result = (entry, sheet = scores, handbook = rules) =>
  decide({ entry, scores: sheet, rules: handbook });

test('one changed word, two different leaders, thirty games', () => {
  assert.equal(gross.replace('GROSS', 'MARGIN'), margin);
  const a = result(gross),
    b = result(margin);
  assert.deepEqual(a.table, b.table);
  assert.deepEqual(a.table, {
    A: { wins: 1, won: 12, lost: 11, margin: 1 },
    B: { wins: 1, won: 10, lost: 7, margin: 3 },
    C: { wins: 1, won: 8, lost: 12, margin: -4 },
  });
  assert.deepEqual([a.advances, b.advances], ['A', 'B']);
});

test('a valid result cannot select an absent, ambiguous or unknown edition', () => {
  for (const e of [undefined, get('entry-unsigned'), gross + margin, 'Edition: NEWEST']) {
    assert.equal(result(e).advances, null);
  }
});
test('read the handbook rather than mapping edition names directly to winners', () => {
  const reversed = rules
    .replace('GROSS', 'SWAP')
    .replace('MARGIN', 'GROSS')
    .replace('SWAP', 'MARGIN');
  assert.equal(result(gross, scores, reversed).advances, 'B');
  assert.throws(() => result(margin, scores, rules.replace('minus', 'plus')), /Unsupported/);
  assert.throws(() => result(margin, scores, rules + rules), /Unresolved/);
});
test('all six row permutations and both home-away orientations yield the same table', () => {
  const rows = scores.split('\n').slice(4, 7);
  const flipped = rows.map((r) => r.split('').reverse().join(''));
  for (const set of [rows, flipped])
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 3; j++) {
        if (i === j) continue;
        const sheet = scores.replace(rows.join('\n'), [set[i], set[j], set[3 - i - j]].join('\n'));
        assert.deepEqual(result(margin, sheet), result(margin));
      }
});
test('match wins come first, even if the winner has a smaller game margin', () => {
  const sheet = scores.replace('C 7-6 A', 'C 6-7 A');
  assert.equal(result(undefined, sheet).advances, 'A');
});
test('a shared metric lead stays with the desk', () => {
  const tied = scores.replace('6-4', '6-2').replace('6-1', '6-2').replace('7-6', '6-2');
  for (const entry of [gross, margin]) assert.equal(result(entry, tied).advances, null);
});
test('reject incomplete, invalid and duplicate match rows', () => {
  for (const row of ['C 6-5 A', 'C 7-4 A', 'C 6-6 A', 'C 6-0 C', 'B 4-6 A', 'A 8-6 C', 'C 6-1 X']) {
    assert.throws(() => result(gross, scores.replace('C 7-6 A', row)));
  }
  assert.throws(() => result(margin, scores.replace('C 7-6 A\n', '')));
});
test('exhaust every legal score triple under these one-set rules', () => {
  const all = ['6-0', '6-1', '6-2', '6-3', '6-4', '7-5', '7-6'];
  all.push(...all.map((s) => s.split('').reverse().join('')));
  let held = 0,
    divergent = 0,
    cases = 0;
  for (const ab of all)
    for (const bc of all)
      for (const ca of all) {
        const sheet = scores
          .replace('A 6-4 B', 'A ' + ab + ' B')
          .replace('B 6-1 C', 'B ' + bc + ' C')
          .replace('C 7-6 A', 'C ' + ca + ' A');
        const g = result(gross, sheet),
          m = result(margin, sheet);
        // Independent oracle: derive pairs from match positions instead of parsing
        // the sheet. A tied maximum leaves the decision with the event desk.
        const [a, b, c] = [ab, bc, ca].map((score) => score.split('-').map(Number));
        const won = [a[0] + c[1], a[1] + b[0], b[1] + c[0]];
        const lost = [a[1] + c[0], a[0] + b[1], b[0] + c[1]];
        const matchWins = [a, b, c].map(([x, y]) => Number(x > y));
        const first = [
          matchWins[0] + 1 - matchWins[2],
          matchWins[1] + 1 - matchWins[0],
          matchWins[2] + 1 - matchWins[1],
        ];
        for (const [observed, metric] of [
          [g, won],
          [m, won.map((w, i) => w - lost[i])],
        ]) {
          const lookup = first.includes(2) ? first : metric;
          const top = Math.max(...lookup);
          const winner =
            lookup.indexOf(top) === lookup.lastIndexOf(top) ? 'ABC'[lookup.indexOf(top)] : null;
          assert.equal(observed.advances, winner);
        }
        const rows = Object.values(g.table);
        assert.equal(
          rows.reduce((a, r) => a + r.wins, 0),
          3,
        );
        assert.equal(
          rows.reduce((a, r) => a + r.margin, 0),
          0,
        );
        assert.deepEqual(g.table, m.table);
        if (rows.some((r) => r.wins === 2)) assert.equal(g.advances, m.advances);
        if (!g.advances || !m.advances) held++;
        else if (g.advances !== m.advances) divergent++;
        cases++;
      }
  assert.deepEqual({ cases, held, divergent }, { cases: 2744, held: 200, divergent: 150 });
  console.log({ cases, held, divergent });
});
