import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createClient, isSuccessful } from 'genlayer-js';
import { studioDevnet } from 'genlayer-js/chains';
import { TransactionHashVariant } from 'genlayer-js/types';

const client = createClient({ chain: studioDevnet });
const files = ['studio-dev.json', 'indonesia-studio-dev.json'];
const read = name => readFile(new URL('../evidence/' + name, import.meta.url), 'utf8');
if (await client.getChainId() !== 61997) throw Error('Unexpected chain');
const capturedAt = new Date().toISOString();

for (const file of files) {
  const e = JSON.parse(await read(file));
  const get = async (hash, call) => {
    const t = await client.getTransaction({ hash });
    if (t.statusName !== 'FINALIZED' || !isSuccessful(t)) throw Error('Not finalized: ' + hash);
    const target = t.to_address ?? t.to;
    if (call && target?.toLowerCase() !== e.contract.toLowerCase()) throw Error('Receipt belongs to a different contract');
    const preserved = { hash, status: t.statusName, execution: t.txExecutionResultName };
    if (call) preserved.contract = target;
    return preserved;
  };
  const deployReceipt = await get(e.deploy, false);
  const recordReceipt = await get(e.record, true);
  const result = await client.readContract({
    address:e.contract, functionName:'report', args:[e.region,e.day,BigInt(e.revision)],
    transactionHashVariant:TransactionHashVariant.LATEST_FINAL,
  });
  const report = JSON.parse(result);
  for (const k of ['region','day','revision','count','m6_plus','peak_milli','digest'])
    if (report[k] !== e[k]) throw Error('Unexpected report ' + k);
  if (createHash('sha256').update(JSON.stringify(report.events)).digest('hex') !== report.digest)
    throw Error('Bad report digest');
  const output = {
    kind:'ARCHIVE_NOT_LIVE', capturedAt, chain:e.chain, contract:e.contract,
    deployReceipt, recordReceipt, report,
  };
  await writeFile(new URL('../public/archives/' + e.region + '.json', import.meta.url), JSON.stringify(output,null,2) + '\n');
  console.log(e.region, 'receipt FINALIZED, archived revision', report.revision);
}
