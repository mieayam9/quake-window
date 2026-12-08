import { readFile } from 'node:fs/promises';
import { createClient } from 'genlayer-js';
import { studioDevnet } from 'genlayer-js/chains';
const rpc = createClient({chain: studioDevnet});
const chain = await rpc.getChainId();
if (chain !== 61997) throw new Error('Unexpected chain ' + chain);
const code = await readFile(new URL('../contracts/quake_window.py', import.meta.url), 'utf8');
const schema = await rpc.getContractSchemaForCode(code);
const evidence = JSON.stringify(schema, null, 2);
for (const name of ['latest_revision', 'report', 'record']) {
  if (!evidence.includes('"' + name + '"')) throw Error('Missing schema method ' + name);
}
console.log(evidence);
