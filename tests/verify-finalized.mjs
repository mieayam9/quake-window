import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createClient, isSuccessful } from 'genlayer-js';
import { studioDevnet } from 'genlayer-js/chains';
import { TransactionHashVariant } from 'genlayer-js/types';
const evidence = JSON.parse(await readFile(new URL(process.argv.includes('--indonesia') ? '../evidence/indonesia-studio-dev.json' : '../evidence/studio-dev.json', import.meta.url)));
const client = createClient({ chain: studioDevnet });
if (await client.getChainId() !== evidence.chain) throw Error('Wrong chain');
for (const name of ['deploy', 'record']) {
  const t = await client.getTransaction({ hash: evidence[name] });
  if (t.statusName !== 'FINALIZED' || !isSuccessful(t)) throw Error(name + ' did not finalize successfully');
  console.log(name, t.statusName, t.txExecutionResultName);
}
const raw = await client.readContract({
  address:evidence.contract, functionName:'report', args:[evidence.region,evidence.day,BigInt(evidence.revision)],
  transactionHashVariant:TransactionHashVariant.LATEST_FINAL,
});
const report = JSON.parse(raw);
for (const key of ['region','day','revision','count','m6_plus','peak_milli','digest'])
  if (report[key] !== evidence[key]) throw Error('Evidence mismatch: '+key);
if (createHash('sha256').update(JSON.stringify(report.events)).digest('hex') !== evidence.digest)
  throw Error('Event digest mismatch');
console.log('Finalized revision', report.revision, 'matched:', report.count, 'M5+,', report.m6_plus, 'M6+, peak', report.peak_milli / 1000);
