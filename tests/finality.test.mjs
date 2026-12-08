import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { followFinality, parsePending } from '../src/finality.js';
const hash = '0x' + '1'.repeat(64);
const tick = () => new Promise(resolve => setImmediate(resolve));

function harness(steps, revisions, override = {}) {
  const events = [];
  const delays = [];
  const seen = [];
  const watch = followFinality({
    pending: {hash, previous:0n},
    getTransaction: async h => {
      seen.push(h);
      const next = steps.shift();
      if (next instanceof Error) throw next;
      return next;
    },
    readLatest: async () => revisions.shift(),
    readReport: async revision => ({ revision }),
    succeeded: tx => tx.ok === true,
    notify: event => events.push(event),
    schedule: (_fn, ms) => delays.push(ms),
    cancel: () => {},
    ...override,
  });
  return { events, delays, seen, watch };
}

test('migrates old hashes from local storage and rejects malformed entries', () => {
  assert.deepEqual(parsePending(hash), { hash, previous:null });
  assert.deepEqual(parsePending(JSON.stringify({hash, previous:'2'})), { hash, previous:2n });
  for (const bad of [null, 'garbage', '{"hash":"0x1"}', JSON.stringify({hash, previous:'-1'})]) {
    assert.equal(parsePending(bad), null);
  }
});

test('404, ACCEPTED, finalized with lagging index and then report refresh use one hash', async () => {
  const h = harness([Error('not indexed'), {statusName:'ACCEPTED'}, {statusName:'FINALIZED', ok:true}], [0n, 1n]);
  await tick();
  assert.equal(h.events.at(-1).phase, 'unavailable');
  await h.watch.checkNow();
  assert.deepEqual(h.events.at(-1), {phase:'waiting', accepted:true});
  await h.watch.checkNow();
  assert.equal(h.events.at(-1).phase, 'indexing');
  await h.watch.checkNow();
  assert.deepEqual(h.events.at(-1), {phase:'done', latest:1n, revision:1n, report:{revision:1n}});
  await h.watch.checkNow();
  assert.deepEqual(h.seen, [hash, hash, hash]);
});

test('a finalized unsuccessful receipt ends the watch without reading state', async () => {
  const h = harness([{statusName:'FINALIZED', ok:false}], [], {readLatest: async () => assert.fail('unexpected read')});
  await tick();
  await h.watch.checkNow();
  assert.deepEqual(h.events, [{phase:'failed'}]);
  assert.deepEqual(h.seen, [hash]);
});

test('cancellation is terminal and never reads a report', async () => {
  const h = harness([{statusName:'CANCELED'}], [], {readLatest: async () => assert.fail('unexpected read')});
  await tick();
  assert.deepEqual(h.events, [{phase:'failed'}]);
  assert.equal(h.delays.length, 0);
});

test('network failure backs off with a cap', async () => {
  const h = harness(Array.from({length:6}, () => Error('RPC unavailable')), []);
  await tick();
  for (let i=0; i<5; i++) await h.watch.checkNow();
  assert.deepEqual(h.delays,[5000,10000,20000,30000,30000,30000]);
  assert.equal(h.events.length,6);
});

test('manual refresh does not overlap the in-flight poll and stop ignores late data', async () => {
  let resolve, calls=0;
  const h = harness([], [], {getTransaction: () => { calls++; return new Promise(r => {resolve=r;}); }});
  await h.watch.checkNow();
  assert.equal(calls,1);
  h.watch.stop();
  resolve({statusName:'ACCEPTED'});
  await tick();
  assert.deepEqual(h.events, []);
});

test('reload of legacy pending hash resolves against the latest finalized revision', async () => {
  const h = harness([{statusName:'FINALIZED', ok:true}], [3n], {pending:parsePending(hash)});
  await tick();
  assert.equal(h.events[0].report.revision, 3n);
});
