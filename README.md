# Quake Window

A historical seismic review desk for a team that needs a shared, reproducible
snapshot of which M5+ events its notes refer to. A reviewer can link a specific
revision and see catalog IDs, UTC event times, magnitudes and the exact source
query without a wallet. The application is not an earthquake warning system,
an official safety assessment, or a claim of catalog completeness.

## Live demo for reviewers

[Open Quake Window](https://quake-window.vercel.app/). It loads the finalized Taiwan example automatically.
No account or wallet is needed to review either snapshot.

| Example | Finalized result | On-chain evidence |
| --- | --- | --- |
| [Taiwan, 3 April 2024 UTC](https://quake-window.vercel.app/?contract=0xd27cDcE1c7BF5b1D6c97Bda1C9eee83F23a2f12C&region=taiwan&day=2024-04-03&revision=1) | 20 events M5+, including 1 event M6+; peak 6.4 | [Taiwan receipt](https://explorer-studio-dev.genlayer.com/tx/0x13259723c24d5c9709f1d2dc5e4b702d68faa2b051d1e44c3c959e9e755115e4) |
| [Indonesia query box, 2 January 2024 UTC](https://quake-window.vercel.app/?contract=0xd27cDcE1c7BF5b1D6c97Bda1C9eee83F23a2f12C&region=indonesia&day=2024-01-02&revision=1) | USGS: 0 events M≥5.0 matched this box and UTC day; not a claim of no earthquakes | [Indonesia receipt](https://explorer-studio-dev.genlayer.com/tx/0x575864b94e40a70ec0efb83dde5b6f2e9fa7898dcd52bbc54ee5bc4317e3c538) |

The live snapshot appears before the **Advanced** form, where the contract operator can open another window or record a snapshot.

Use **Open transaction in Studio explorer** to check the finalized receipt,
**View USGS query** to inspect the source bounds, and **Link to this revision**
to share the exact snapshot. The app verifies the SHA-256 digest over the
stored event list. For independent read-only reproduction: run
`node tests/verify-finalized.mjs` and
`node tests/verify-finalized.mjs --indonesia`. No signing is required.

Build the deployed demo mode with `VITE_PUBLIC_DEMO=1 npm run build`.
Studio Dev can reset. If live state is unavailable, the site says so instead
of substituting a zero count. The saved [Taiwan archive](public/archives/taiwan.json)
and [Indonesia archive](public/archives/indonesia.json) include the full report,
its digest and a summary of both finalized receipts. They document what was
verified at capture time and are not a live network response. Compare their
digests offline with `node --test tests/archive.test.mjs`.

### Why the Indonesia example shows zero

The query uses 2 January 2024 UTC (starting at 07:00 WIB, not midnight WIB) and the catalog box 12°S–6°N,
94°E–142°E, not Indonesia’s national boundaries. It uses the USGS
magnitude with a cutoff of 5.0. At about 11:46 WIB, BMKG lists a
[Kupang event as M5.1](https://stamet-tanjungpinang.bmkg.go.id/wp-content/uploads/2024/02/Buletin-Meteorologi-Edisi-Februari-2024.pdf#page=19);
a nearby [USGS event at the same time](https://earthquake.usgs.gov/earthquakes/eventpage/us6000m12y/executive)
is listed as M4.9, below the cutoff. The match is based on time and location,
not a shared event ID. The comparison is explanatory; GenLayer validated the
USGS query only. Nothing in the on-chain report was changed.

## What GenLayer does

The owner requests a snapshot for one UTC day in a supported geographic box
(Taiwan, Japan or Indonesia). Boxes are catalog query bounds, not national
borders. The Intelligent Contract builds a fixed USGS URL; no user URL or LLM
output is accepted. With GenLayer strict equivalence, validators fetch the
catalog independently and must agree on the sorted projection of event IDs,
UTC milliseconds and milli-magnitudes. Ignored data includes place text and
fetch-time metadata. The contract stores a SHA-256 digest, event list and
summary. New observations append a revision only when facts change; a stale
write or malformed, unavailable, oversized or disagreeing source does not
create a report. A successful revision is not evidence of independent
catalogs; validators are corroborating observations of the same USGS source.
Very busy days with over 50 matching events are rejected rather than truncated.
This version covers 2000–2025. It never transfers grant funds or other assets;
recording on Studio Dev may use testnet fees.

The app reads finalized state with GenLayerJS 2.2.0 on Studio Dev (61997),
checks the stored digest locally, links the receipt/contract and supports
operator writes through an EIP-1193 wallet. A known pending hash is retained on
this browser and origin to avoid blind resubmission. If a wallet reports a
network failure without a hash, check its activity before retrying.

## Run and reproduce

Requires Node.js 22.12+ and Python 3.10+ for the test suite.

```sh
npm ci
npm test
npm run build
node tests/studio-schema.mjs
npm run dev
```

1. In [Studio Dev](https://studio-dev.genlayer.com), load
   `contracts/quake_window.py` and deploy it (no constructor arguments).
2. In the app, enter that contract address, select Taiwan and **2024-04-03**
   (UTC), then press **Read finalized record**. A new deployment starts empty.
3. As the deployer, select **Record via wallet** and confirm on Studio Dev.
   After finalization, the app should display revision 1 and the event list.
   The checked-in USGS response has 20 M5+ events, one M6+ and peak 6.4.
   A later catalog revision can change these values. No production funds needed.
4. Open the revision permalink in a signed-out browser and compare the digest.
   Verify the transaction in the Studio Dev explorer. A duplicate write or a
   wallet other than the deployer must not create another revision.

Vercel setup when approved: Vite preset, build `npm run build`, output `dist`.
Set the optional **public** `VITE_CONTRACT_ADDRESS` to make the live snapshot
load by default. No API keys or wallet secrets belong in this repository.

## Evidence and remaining gate

The fixture is one raw response from the public [USGS Earthquake Catalog
API](https://earthquake.usgs.gov/fdsnws/event/1/) using the exact Taiwan
bounds and UTC window described above. Contract replay tests compare leader
and validator observations locally; they do not prove real network consensus.
The Studio Dev schema check uses the live GenVM introspection RPC and does not
deploy or broadcast. The wallet flow and finalized read-only reports were verified in Chrome.
The demo is public; this source bundle and the GenLayer submission remain separate.
Studio Dev is a test network and may reset.

Reference: [GenLayer Equivalence
Principle](https://docs.genlayer.com/developers/intelligent-contracts/equivalence-principle).

### Live Studio Dev smoke test

The Quake Window contract was deployed in Full Consensus mode, and
`record("taiwan", "2024-04-03", 0)` was submitted from the app through OKX.
Both receipts finalized successfully. The finalized revision contains 20
M5+ events, 1 M6+ event, and a peak magnitude of 6.4. Read-only verification
(no wallet): `node tests/verify-finalized.mjs`. The contract address,
transaction hashes and expected digest are in `evidence/studio-dev.json`.
Do not rerun the write just to verify this existing snapshot.

### Transaction recovery (v0.1.1)

The app stores a valid hash for the selected contract, region and UTC day.
If confirmation takes longer than expected, it continues read-only receipt
checks with backoff. Reloading the same window resumes checks, including
hashes saved by v0.1.0. Recording is disabled for that window while its hash
is pending. On successful finalization the app waits for the finalized
revision to be readable, verifies its digest, and displays its receipt.
This does not retry a submission or sign a transaction; if the wallet
returned no hash, inspect wallet activity before clicking Record again.
