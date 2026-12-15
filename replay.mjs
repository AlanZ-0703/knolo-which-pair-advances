import { decide } from './competition.mjs';
import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, copyFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

const home = dirname(fileURLToPath(import.meta.url));
const read = (file) => readFileSync(file, 'utf8');
const load = (file) => JSON.parse(read(file));
const save = (file, data) => writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
const digest = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
const local = join(home, '.local');
mkdirSync(local, { recursive: true });
const run = mkdtempSync(join(local, 'match-'));
const env = {
  HOME: run,
  USERPROFILE: run,
  GROK_HOME: run,
  PATH: process.env.PATH,
  ...(process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot } : {}),
  TEMP: run,
  TMP: run,
  TMPDIR: run,
  NO_COLOR: '1',
  LANG: 'C.UTF-8',
};
const tools = { cli: 'knolo', box: 'knolo-box', mcp: 'knolo-mcp' };
const exe = (name) => join(home, 'node_modules', '@knolo', name, 'bin', tools[name] + '.mjs');
function invoke(tool, args, success = true) {
  const r = spawnSync(process.execPath, [exe(tool), ...args], {
    cwd: run,
    env,
    encoding: 'utf8',
    timeout: 30000,
  });
  if (r.error) throw r.error;
  if (success) assert.equal(r.status, 0, [tool, ...args, r.stderr, r.stdout].join(' '));
  else assert.ok(r.status > 0, 'expected a failed command');
  return (r.stdout + r.stderr).trim();
}
const cli = (...args) => invoke('cli', args);
function build(edition) {
  const dir = join(run, edition),
    source = join(dir, 'source'),
    output = join(dir, 'out');
  mkdirSync(source, { recursive: true });
  const docs = {};
  for (const key of ['entry', 'rules', 'scores']) {
    const input = join(home, 'source', (key === 'entry' ? key + '-' + edition : key) + '.txt');
    const text = read(input).replaceAll('\r\n', '\n').trimEnd() + '\n';
    writeFileSync(join(source, key + '.txt'), text);
    docs[key] = text;
  }
  const config = join(dir, 'box.json');
  save(config, {
    grokHome: dir,
    output,
    agentId: 'box',
    agents: ['box'],
    autoRebuild: false,
    scopes: {
      files: { roots: [source] },
      skills: { roots: [] },
      memory: { roots: [] },
      transcripts: { roots: [] },
    },
  });
  invoke('box', ['build', '--config', config]);
  const { scopes } = load(join(output, 'pins.json'));
  assert.deepEqual(Object.keys(scopes), ['files']);
  const { sha256, stateRoot } = scopes.files;
  const image = join(output, 'files.v5'),
    policy = join(output, 'policy.json');
  assert.equal(digest(image), sha256);
  const mcp = join(dir, 'mcp.json');
  save(mcp, {
    agentId: 'box',
    sessionId: 'juniper-replay',
    auditDir: join(dir, 'audit'),
    mounts: [
      {
        id: 'juniper',
        path: image,
        sha256,
        stateRoot,
        policyPath: policy,
        agents: ['box'],
        principal: 'box:reader',
      },
    ],
  });
  return { dir, docs, image, policy, mcp, pin: { sha256, stateRoot } };
}
async function mounted(config, handler) {
  const child = spawn(process.execPath, [exe('mcp'), '--config', config], {
    cwd: run,
    env,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let seq = 0,
    err = '';
  child.stderr.on('data', (s) => (err += s));
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity })[
    Symbol.asyncIterator
  ]();
  function send(obj) {
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...obj }) + '\n');
  }
  async function rpc(method, params) {
    const id = ++seq;
    send({ method, params, id });
    for (;;) {
      const line = await lines.next();
      if (line.done) throw Error('MCP exited: ' + err);
      const res = JSON.parse(line.value);
      if (res.id !== id) continue;
      if (res.error || res.result?.isError) throw Error(JSON.stringify(res));
      return res.result;
    }
  }
  const timer = setTimeout(() => child.kill(), 30000);
  try {
    await rpc('initialize', {
      protocolVersion: '2025-11-25',
      capabilities: {},
      clientInfo: { name: 'juniper-replay', version: '1.0.0' },
    });
    send({ method: 'notifications/initialized' });
    return await handler(async (name, args) => {
      const r = await rpc('tools/call', { name, arguments: args });
      return r.structuredContent ?? JSON.parse(r.content[0].text);
    });
  } finally {
    clearTimeout(timer);
    child.stdin.end();
    child.kill();
  }
}

const editions = { gross: 'A', margin: 'B', unsigned: null };
const query = 'Juniper pool';
const published = join(home, 'evidence');
const mode = process.argv[2] ?? '--test';
assert.ok(['--verify-only', '--rebuild', '--test'].includes(mode));

async function search({ mcp, docs, pin }) {
  return mounted(mcp, async (call) => {
    const { hits } = await call('knolo_search', { query, limit: 6 });
    assert.equal(hits.length, 3);
    const found = {},
      ids = {};
    for (const { imageId, objectId, stateRoot, receiptId } of hits) {
      assert.equal(imageId, 'juniper');
      assert.equal(stateRoot, pin.stateRoot);
      assert.equal(receiptId, hits[0].receiptId);
      const chunk = await call('knolo_get', { imageId, objectId, stateRoot });
      const m = /^source: source\/(entry|rules|scores)\.txt\nlocator: [^\n]+\n\n([\s\S]+)$/.exec(
        chunk.content,
      );
      assert.ok(m, 'unrecognized source locator');
      const [, key, text] = m;
      assert.equal(found[key], undefined);
      assert.equal(text.trim(), docs[key].trim());
      found[key] = text;
      ids[key] = objectId;
    }
    return { ids, receiptId: hits[0].receiptId, result: decide(found) };
  });
}
function checkReceipt(image, bundle, pin, ids) {
  assert.equal(digest(image), pin.sha256);
  const verified = JSON.parse(cli('receipt', 'verify', bundle, '--pack', image));
  const citation = JSON.parse(cli('receipt', 'cite', bundle, '--pack', image));
  assert.equal(verified.ok, true);
  assert.equal(verified.integrity, 'record-and-replay');
  assert.equal(verified.decision, 'allow');
  assert.equal(verified.byteSha256, pin.sha256);
  assert.equal(verified.stateRoot, pin.stateRoot);
  assert.equal(citation.bundleSha256, 'sha256-' + digest(bundle));
  assert.deepEqual(citation.pack, { byteSha256: pin.sha256, stateRoot: pin.stateRoot });
  const rec = load(bundle).receipt;
  assert.equal(rec.query, query);
  assert.equal(rec.hitCount, 3);
  assert.deepEqual(rec.queryResult.hits.map((h) => h.objectId).sort(), Object.values(ids).sort());
  return { verified, citation };
}
function artifacts(folder) {
  return Object.fromEntries(
    ['event.v5', 'receipt.json', 'result.json', 'verify.json', 'cite.json'].map((file) => [
      file.split('.')[0],
      join(folder, file),
    ]),
  );
}
function checkPublished(edition) {
  const a = artifacts(join(published, edition));
  const summary = load(a.result);
  const { verified, citation } = checkReceipt(a.event, a.receipt, summary.pin, summary.ids);
  assert.deepEqual(verified, load(a.verify));
  assert.deepEqual(citation, load(a.cite));
  return summary;
}
async function produce(edition) {
  const event = build(edition);
  const { ids, result, receiptId } = await search(event);
  const summary = { edition, pin: event.pin, ids, result };
  const bundle = join(event.dir, 'receipt.json');
  cli('receipt', 'export', receiptId, '--config', event.mcp, '--out', bundle);
  const { verified, citation } = checkReceipt(event.image, bundle, event.pin, ids);
  if (mode === '--rebuild') {
    const target = join(published, edition);
    mkdirSync(target, { recursive: true });
    const a = artifacts(target);
    for (const path of [event.image, bundle]) {
      const content = read(path);
      assert.ok(!content.includes(home) && !content.includes(home.replaceAll('\\', '\\\\')));
      assert.doesNotMatch(content, /(?:[A-Z]:\\+Users\\|\/(?:Users|home)\/|@.*?\.(?:com|net)\b)/i);
    }
    copyFileSync(event.image, a.event);
    copyFileSync(bundle, a.receipt);
    save(a.result, summary);
    save(a.verify, verified);
    save(a.cite, citation);
  } else {
    assert.deepEqual(summary, checkPublished(edition), 'new replay diverged from frozen evidence');
  }
  return summary;
}
const summaries = {};
for (const [edition, expected] of Object.entries(editions)) {
  const r = mode === '--verify-only' ? checkPublished(edition) : await produce(edition);
  assert.equal(r.edition, edition);
  assert.equal(r.result.advances, expected);
  summaries[edition] = r;
  console.log(
    edition + ': ' + (expected ?? 'REFER TO DESK') + ' | ' + r.pin.sha256 + ' | ' + r.pin.stateRoot,
  );
}
for (const [field, count] of [
  ['entry', 3],
  ['rules', 1],
  ['scores', 1],
]) {
  assert.equal(new Set(Object.values(summaries).map((r) => r.ids[field])).size, count);
}
assert.equal(new Set(Object.values(summaries).map((r) => r.pin.stateRoot)).size, 3);
const ref = artifacts(join(published, 'gross'));
const other = artifacts(join(published, 'margin'));
const feedback = invoke('cli', ['receipt', 'verify', ref.receipt, '--pack', other.event], false);
assert.match(feedback, /mismatch|does not match|different|invalid pin/i);
console.log('Cross-edition check rejected as expected:', feedback);
console.log('OK. Receipts replay the lookup. The local rule interpreter decides the result.');
