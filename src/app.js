import { createClient, isSuccessful } from 'genlayer-js';
import { studioDevnet } from 'genlayer-js/chains';
import { TransactionHashVariant } from 'genlayer-js/types';
import { followFinality, parsePending } from './finality.js';
import evidence from '../evidence/studio-dev.json';
import indonesiaEvidence from '../evidence/indonesia-studio-dev.json';
import './style.css';
const $ = id => document.getElementById(id);
const rpc = createClient({ chain: studioDevnet });
const EXPLORER = 'https://explorer-studio-dev.genlayer.com/';
const addressRx = /^0x[0-9a-f]{40}$/i;
const params = new URLSearchParams(location.search);
const demo = import.meta.env.VITE_PUBLIC_DEMO === '1';
const hashRx = /^0x[0-9a-f]{64}$/i;
const indonesiaReceipt = indonesiaEvidence.record;
const examples = [
  { region:'taiwan', day:'2024-04-03', label:'Taiwan · 20 matching events', hash:evidence.record },
];
if (hashRx.test(indonesiaReceipt)) examples.push(
  { region:'indonesia', day:'2024-01-02', label:'Indonesia · 0 USGS matches', hash:indonesiaReceipt });
const exampleUrl = (example) => '?' + new URLSearchParams({
  contract:evidence.contract, region:example.region, day:example.day, revision:'1',
});
const landing = demo && !['contract','region','day','revision'].some(k => params.has(k));
const testAddress = params.get('contract') ?? import.meta.env.VITE_CONTRACT_ADDRESS ?? (demo ? evidence.contract : '');
if (addressRx.test(testAddress)) $('address').value = testAddress;
if (['taiwan', 'japan', 'indonesia'].includes(params.get('region'))) $('region').value = params.get('region');
if (/^20[0-2]\d-\d\d-\d\d$/.test(params.get('day') ?? '')) $('day').value = params.get('day');
if (landing || /^[1-9][0-9]{0,8}$/.test(params.get('revision') ?? '')) $('revision').value = landing ? '1' : params.get('revision');
$('advanced').open = !demo || !addressRx.test($('address').value) || !$('query').checkValidity();
if (demo) {
  $('examples').hidden = false;
  for (const item of examples) {
    const a = document.createElement('a');
    a.href = exampleUrl(item); a.textContent = item.label;
    $('example-links').append(a);
  }
}
let busy = false, confirmed = null, monitor = null;
const pendingInTab = new Map();
const key = i => 'qw-61997:' + [i.address.toLowerCase(), i.region, i.day].join(':');
function getPending(input) {
  const name = key(input);
  try { return parsePending(localStorage.getItem(name)) ?? pendingInTab.get(name) ?? null; }
  catch { return pendingInTab.get(name) ?? null; }
}
function savePending(input, pending) {
  pendingInTab.set(key(input), pending);
  try { localStorage.setItem(key(input), JSON.stringify({hash:pending.hash, previous:String(pending.previous)})); }
  catch { /* the active tab can still track the receipt */ }
}
function clearPending(input, pending) {
  pendingInTab.delete(key(input));
  try {
    if (parsePending(localStorage.getItem(key(input)))?.hash === pending.hash) localStorage.removeItem(key(input));
  } catch { /* browser storage is unavailable */ }
}
const status = message => { $('status').textContent = message; };
function inputs() {
  const address = $('address').value.trim(), region = $('region').value, day = $('day').value;
  return { address, region, day };
}
function cell(tag, text) {
  const element = document.createElement(tag);
  element.textContent = text;
  return element;
}
async function render(data, input, revision, isCurrent = () => true) {
  const trustedSource = new URL(data.source);
  if (trustedSource.origin !== 'https://earthquake.usgs.gov' || trustedSource.pathname !== '/fdsnws/event/1/query' ||
      data.region !== input.region || data.day !== input.day || data.revision !== Number(revision) || !Array.isArray(data.events) ||
      data.count !== data.events.length || !/^[0-9a-f]{64}$/.test(data.digest)) throw Error('Unexpected report from this address.');
  if (!data.events.every(row => Array.isArray(row) && row.length === 3 && /^[a-z0-9_-]{1,48}$/.test(row[0]) &&
      Number.isSafeInteger(row[1]) && Number.isSafeInteger(row[2]))) throw Error('Invalid event data.');
  const sum = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(data.events)));
  if (Array.from(new Uint8Array(sum), n => n.toString(16).padStart(2, '0')).join('') !== data.digest)
    throw Error('Snapshot digest does not match the records.');
  if (!isCurrent()) return;
  const link = new URL(location.href);
  link.search = new URLSearchParams({contract:input.address, region:input.region, day:input.day, revision:String(revision)});
  $('permalink').href = link.href;
  $('identity').textContent = `${data.day} / REVISION ${data.revision}`;
  $('metrics').replaceChildren(...[['M5+ events', data.count], ['M6+ events', data.m6_plus], ['Peak magnitude', data.count ? (data.peak_milli / 1000).toFixed(3) : '—']].map(([name, value]) => {
    const div = cell('div', ''); div.className = 'metric'; div.append(cell('strong', value), cell('span', name)); return div;
  }));
  $('events').replaceChildren(...data.events.map(([id, ms, magnitude]) => {
    const row = document.createElement('tr');
    row.append(cell('td', id), cell('td', new Date(ms).toISOString().replace('T', ' ').replace('Z', '')), cell('td', (magnitude / 1000).toFixed(3)));
    return row;
  }));
  if (!data.events.length) {
    const row = document.createElement('tr'), td = cell('td', 'No catalog events of magnitude 5.0 or higher matched this region and UTC day. Smaller events are outside this query.'); td.colSpan = 3; row.append(td); $('events').append(row);
  }
  $('indonesia-context').hidden = !(input.address.toLowerCase() === indonesiaEvidence.contract.toLowerCase() &&
    input.region === indonesiaEvidence.region && input.day === indonesiaEvidence.day &&
    data.revision === indonesiaEvidence.revision && data.count === 0 && data.digest === indonesiaEvidence.digest);
  $('digest').textContent = data.digest;
  $('source').href = trustedSource.href;
  $('explorer').href = EXPLORER + 'address/' + input.address;
  $('results').hidden = false;
}
const read = (input, functionName, args) => rpc.readContract({
  address: input.address, functionName, args, transactionHashVariant: TransactionHashVariant.LATEST_FINAL,
});
function lock(value) {
  busy = value;
  for (const control of $('query').elements) control.disabled = value;
  $('record').disabled = value || !confirmed || Boolean(confirmed.pending);
}
function receipt(hash) {
  const a = cell('a', 'Open transaction in Studio explorer');
  a.href = EXPLORER + 'tx/' + hash; a.target = '_blank'; a.rel = 'noopener noreferrer';
  $('receipt').replaceChildren(a);
}
function watch(input, pending) {
  monitor?.stop();
  receipt(pending.hash);
  status('Transaction sent. Checking finality automatically. Do not send again.');
  monitor = followFinality({
    pending,
    getTransaction: hash => rpc.getTransaction({ hash }),
    readLatest: async () => BigInt(await read(input, 'latest_revision', [input.region, input.day])),
    readReport: async rev => JSON.parse(await read(input, 'report', [input.region, input.day, rev])),
    succeeded: isSuccessful,
    notify: async event => {
      if (confirmed !== input) return;
      if (event.phase === 'waiting') return status(event.accepted ?
        'Accepted by validators. Waiting for finality. Do not send again.' :
        'Transaction sent. Checking finality automatically. Do not send again.');
      if (event.phase === 'unavailable') return status('Receipt not available yet. Retrying automatically. Do not send again.');
      if (event.phase === 'indexing') return status('Transaction finalized. Waiting for the finalized report to become readable.');
      if (event.phase === 'done') {
        $('live-unavailable').hidden = true;
        try {
          await render(event.report, input, event.revision, () => confirmed === input);
          if (confirmed !== input) return;
          $('revision').value = String(event.revision);
          input.latest = event.latest;
        } catch (error) {
          if (confirmed === input) status('Finalized, but report validation failed: ' + error.message);
          return;
        }
      }
      if (confirmed !== input) return;
      clearPending(input, pending); input.pending = null;
      lock(false);
      status(event.phase === 'done' ? 'Transaction finalized. Snapshot verified and loaded.' :
        'The transaction ended without a successful update. Check the receipt before trying again.');
    },
  });
}

async function load() {
  monitor?.stop();
  const input = inputs();
  const requested = $('revision').value;
  const pending = getPending(input);
  confirmed = null; $('results').hidden = true; $('receipt').replaceChildren();
  $('live-unavailable').hidden = true;
  lock(true); status('Reading finalized state…');
  try {
    const latest = BigInt(await read(input, 'latest_revision', [input.region, input.day]));
    const rev = requested ? BigInt(requested) : latest;
    if (rev < 0n || rev > latest) throw Error('That revision has not been recorded.');
    if (rev > 0n) {
      await render(JSON.parse(await read(input, 'report', [input.region, input.day, rev])), input, rev);
      if (demo && rev === 1n && input.address.toLowerCase() === evidence.contract.toLowerCase()) {
        const example = examples.find(x => x.region === input.region && x.day === input.day);
        if (example) receipt(example.hash);
      }
    }
    confirmed = { ...input, latest, pending };
    status(latest ? 'Finalized snapshot loaded. A new revision is only recorded if the source changed.' :
      'No finalized snapshot yet. The operator can record this window using a Studio Dev wallet.');
  } catch (error) {
    if (pending) confirmed = { ...input, latest: null, pending };
    $('live-unavailable').hidden = !demo;
    status(error.shortMessage ?? error.message);
  } finally {
    if (pending) watch(confirmed, pending);
    lock(false);
  }
}
$('query').addEventListener('submit', event => { event.preventDefault(); if (!busy) load(); });
$('query').addEventListener('input', () => { if (!busy) {
  monitor?.stop();
  confirmed = null; $('record').disabled = true; $('results').hidden = true; $('receipt').replaceChildren();
  $('live-unavailable').hidden = true;
  status('Read this window before recording.');
}});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && !busy) void monitor?.checkNow();
});
window.addEventListener('storage', event => {
  if (!busy && confirmed && event.key === key(confirmed) && parsePending(event.newValue)) void load();
});
$('record').addEventListener('click', async () => {
  if (!confirmed || busy || confirmed.pending) return;
  const input = confirmed;
  if (getPending(input)) { void load(); return; }
  if (input.latest === null) { void load(); return; }
  const provider = window.okxwallet ?? window.ethereum;
  if (!provider?.request) return status('Open this page with OKX or another compatible wallet.');
  let hash;
  lock(true);
  try {
    status('Waiting for wallet connection…');
    const [account] = await provider.request({ method: 'eth_requestAccounts' });
    if (!addressRx.test(account ?? '')) throw Error('No wallet account connected.');
    const chainId = '0x' + studioDevnet.id.toString(16);
    const current = await provider.request({ method: 'eth_chainId' });
    if (Number(current) !== studioDevnet.id) {
      await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId }] });
    }
    if (Number(await provider.request({ method: 'eth_chainId' })) !== studioDevnet.id) throw Error('Use Studio Dev (61997).');
    const wallet = createClient({ chain: studioDevnet, account, provider });
    const args = [input.region, input.day, input.latest];
    status('Simulating the contract and estimating testnet fees…');
    const estimate = await wallet.estimateTransactionFeesForWrite({ address: input.address, functionName: 'record', args });
    if (Number(await provider.request({ method: 'eth_chainId' })) !== studioDevnet.id ||
        (await provider.request({ method: 'eth_accounts' }))[0]?.toLowerCase() !== account.toLowerCase()) {
      throw Error('Wallet network or account changed. No transaction was sent.');
    }
    if (getPending(input)) {
      await load();
      return;
    }
    status('Confirm the record transaction in your wallet.');
    hash = await wallet.writeContract({ address: input.address, functionName: 'record', args,
      fees: { distribution: estimate.distribution, feeValue: estimate.feeValue } });
    const pending = parsePending(JSON.stringify({ hash, previous: String(input.latest) }));
    if (!pending) throw Error('No usable transaction hash. Check wallet activity before retrying.');
    input.pending = pending;
    savePending(input, pending);
    watch(input, pending);
  } catch (error) { status(error.shortMessage ?? error.message); }
  finally { lock(false); }
});
if (addressRx.test($('address').value) && $('query').checkValidity()) load();
