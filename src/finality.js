// Only reads transaction/index state. Never submits or signs a transaction.
const hashPattern = /^0x[0-9a-f]{64}$/i;
export function parsePending(raw) {
  if (typeof raw !== 'string') return null;
  if (hashPattern.test(raw)) return { hash: raw, previous: null }; // v0.1 migration
  try {
    const entry = JSON.parse(raw);
    if (typeof entry?.hash === 'string' && hashPattern.test(entry.hash) &&
        typeof entry.previous === 'string' && /^(0|[1-9][0-9]{0,77})$/.test(entry.previous))
      return { hash: entry.hash, previous: BigInt(entry.previous) };
  } catch { /* invalid persisted value */ }
  return null;
}

export function followFinality({
  pending, getTransaction, readLatest, readReport, succeeded, notify,
  schedule = setTimeout, cancel = clearTimeout,
}) {
  let timer, stopped = false, running = false, failures = 0, final = null;
  const stop = () => { stopped = true; cancel(timer); };
  const tick = async () => {
    if (stopped || running) return;
    cancel(timer);
    running = true;
    let next = 5000;
    try {
      const tx = final ?? await getTransaction(pending.hash);
      if (stopped) return;
      if (!tx || typeof tx.statusName !== 'string') throw Error('Receipt not indexed');
      if (tx.statusName === 'CANCELED') {
        stop(); notify({ phase: 'failed' }); return;
      }
      if (tx.statusName !== 'FINALIZED') {
        failures = 0;
        notify({ phase: 'waiting', accepted: tx.statusName === 'ACCEPTED' });
        return;
      }
      if (!succeeded(tx)) {
        stop(); notify({ phase: 'failed' }); return;
      }
      final = tx;
      const latest = await readLatest();
      if (stopped) return;
      const revision = pending.previous === null ? latest : pending.previous + 1n;
      if (revision < 1n || latest < revision) throw Error('Finalized report not indexed');
      const report = await readReport(revision);
      if (stopped) return;
      stop(); notify({ phase: 'done', report, revision, latest });
    } catch {
      if (stopped) return;
      failures += 1;
      next = Math.min(30000, 5000 * (2 ** Math.min(failures - 1, 3)));
      notify({ phase: final ? 'indexing' : 'unavailable' });
    } finally {
      running = false;
      if (!stopped) timer = schedule(tick, next);
    }
  };
  void tick();
  return { stop, checkNow: tick };
}
