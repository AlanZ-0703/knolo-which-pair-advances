# Which pair advances?

Three doubles pairs finish on one win apiece. Pair A won the most games.
Pair B lost the fewest. Both desks have the same results and the same
handbook. Can an agent tell which pair to send to the next court?

This is a standalone **Lane 3** example for the
[Knolo Open-Source Challenge](https://github.com/HiveForensics-AI/knolo-core/issues/294).
It uses three tiny V5 Knowledge Images and a local, deterministic scorer.
All matches, documents and competition rules are fictional.

## Read the case

The [score sheet](source/scores.txt) records **A 6–4 B**, **B 6–1 C** and
**C 7–6 A**. A tiebreak set counts as seven games to six.

| Pair | Match wins | Games won | Games lost | Difference |
| --- | ---: | ---: | ---: | ---: |
| A | 1 | 12 | 11 | +1 |
| B | 1 | 10 | 7 | +3 |
| C | 1 | 8 | 12 | −4 |

The [handbook](source/rules.txt) contains both possible clauses. The event
desk chooses one when it registers the pool. Only the `Edition` line in
the registration memo varies across the three copies.

| Memo | Calculation | Decision | Evidence |
| --- | --- | --- | --- |
| [GROSS](source/entry-gross.txt) | Most games won, 12 | A advances | [Result](evidence/gross/result.json) · [Verify](evidence/gross/verify.json) · [Cite](evidence/gross/cite.json) |
| [MARGIN](source/entry-margin.txt) | Best difference, +3 | B advances | [Result](evidence/margin/result.json) · [Verify](evidence/margin/verify.json) · [Cite](evidence/margin/cite.json) |
| [Unrecorded](source/entry-unsigned.txt) | Selection missing | Ask the desk | [Result](evidence/unsigned/result.json) · [Verify](evidence/unsigned/verify.json) · [Cite](evidence/unsigned/cite.json) |

All three queries verify. A search that stops at the first matching
handbook clause could still award the wrong court. If the memo does not
select a clause, the correct answer is to ask which one applies.

## Run it

Tested on Windows with Node.js 24.16.0 and npm 11.13.0. Start in this
directory. The first command fetches the locked public npm packages.
The remaining steps work offline. No account, model, Hub, server port
or credentials are needed.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run verify
npm test
```

- **verify** checks the three supplied bundles against their images,
  compares the emitted verification and citation JSON with the checked-in
  outputs, checks the source object IDs and tries a cross-edition mismatch.
  This quick path does not execute the scorer.
- **test** runs the scoring tests and a fresh end-to-end replay.
  Each run writes a separate directory in `.local/`. It compares the new
  images, source IDs and decisions with the supplied evidence and verifies
  both fresh and frozen receipts. The expected output includes
  `gross: A`, `margin: B`, `unsigned: REFER TO DESK` and a **rejected**
  mismatched bundle.
- **rebuild** is optional. `npm run rebuild` replaces the sample evidence.
  Use it only to regenerate the example. Audit times and receipt IDs can
  change, so fresh bundle hashes can differ while image pins stay fixed.

### Inspect one receipt directly

The CLI is local to this project. These commands are the same on Windows,
Linux and macOS.

```sh
node node_modules/@knolo/cli/bin/knolo.mjs receipt verify evidence/margin/receipt.json --pack evidence/margin/event.v5
node node_modules/@knolo/cli/bin/knolo.mjs receipt cite evidence/margin/receipt.json --pack evidence/margin/event.v5
```

For the negative control, try the old bundle under the other edition.
This command should exit nonzero with a pack byte digest mismatch.

```sh
node node_modules/@knolo/cli/bin/knolo.mjs receipt verify evidence/gross/receipt.json --pack evidence/margin/event.v5
```

## What the replay checks

1. [replay.mjs](replay.mjs) stages exactly three text files per scenario.
   It normalizes line endings and builds the files scope with
   `@knolo/box@0.1.2`. The skills, memory and transcript roots are empty.
2. The runner pins each image by SHA-256 and state root, then starts
   `@knolo/mcp@0.2.4` over local stdio. The fixed `box` agent and
   `juniper-replay` session are example labels. It calls `knolo_search`
   with the same query, **Juniper pool**, on every image.
3. All three hits must belong to the same receipt and state root.
   For each hit, `knolo_get` retrieves the complete source. The runner
   checks its text against the fixture and passes the retrieved texts
   to [competition.mjs](competition.mjs). Source names select the roles
   of the documents, independently of search rank.
4. `@knolo/cli@6.2.11` runs `receipt export`, `receipt verify` and
   `receipt cite`. The runner checks the allowed query, all three hit
   IDs, the bundle hash and both image pins. Only the memo object ID
   changes. See the three `result.json` files for the object-level map.
5. [tests.mjs](tests.mjs) also swaps the handbook definitions, changes
   row order and orientation, rejects bad scores and duplicate pairs,
   and exercises missing or ambiguous rules. Across all 14³ = 2,744
   possible final score triples in this format, 150 produce two
   different outright winners. Another 200 yield a shared lead under
   at least one edition. These are exhaustive counts for this toy format,
   not observed tennis statistics.

A receipt authenticates the lookup against the pinned bytes. It cannot
establish that the desk really chose an edition, validate the recorded
scores or prove the decision text. The scorer is a separate calculation
for this exact three-team, one-set format. It does not parse arbitrary
tournament handbooks.

## Image pins

| Scenario | SHA-256 | State root |
| --- | --- | --- |
| GROSS | `61496972a2e75ad1be5670565f3a03daf87b2f7fd3bac5a7a9b06efbe7a508e6` | `sha256-8adc02d27b2fcabce3ad23ae462001d6e4dabb1f88e2b6be6fd32914159eafac` |
| MARGIN | `8a919a77ad7fbb2f8ce23896bd8cb93510dda50d9ded9c5e87914e2deba6dc06` | `sha256-acda155250a5e7a05e83ad4b7525df1e663570e15cf0bdf28cfbe53e6d86549c` |
| Unrecorded | `c8486185740d6bf78b2d4f98ecd913e1765a14926bda0308c08e5ebdcb1bfdcb` | `sha256-299b9a27fd20cb8ec6c3e39dddffc21591b905812dcf08aa58a130fd703f32f0` |

## Reuse and provenance

The fixtures, scoring logic, replay driver, tests and documentation were
created for this demonstration with OpenAI Codex. Codex generated these
materials, ran the local checks and assembled the resulting CLI evidence.
The inputs contain no player identities or real event data.

This example is released under the [Apache License 2.0](LICENSE).
Dependencies retain their own licenses. The workflow follows Knolo's
[pack guide](https://github.com/HiveForensics-AI/knolo-core/blob/main/docs/guides/pack-share-mount.md),
[receipt bundle guide](https://github.com/HiveForensics-AI/knolo-core/blob/main/docs/guides/receipt-bundle.md)
and [verified answer guide](https://github.com/HiveForensics-AI/knolo-core/blob/main/docs/guides/verified-answer.md).
