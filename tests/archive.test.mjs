import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
for (const [region, metadata] of [['taiwan','studio-dev'],['indonesia','indonesia-studio-dev']]) {
  test(region + ' archived report verifies against the live-demo evidence', async () => {
    const read = async file => JSON.parse(await readFile(new URL('../'+file, import.meta.url)));
    const archive = await read('public/archives/' + region + '.json');
    const proof = await read('evidence/' + metadata + '.json');
    assert.equal(archive.kind, 'ARCHIVE_NOT_LIVE');
    assert.equal(archive.chain, 61997);
    assert.equal(archive.contract, proof.contract);
    assert.equal(archive.deployReceipt.hash, proof.deploy);
    assert.equal(archive.recordReceipt.hash, proof.record);
    for (const receipt of [archive.deployReceipt, archive.recordReceipt]) {
      assert.equal(receipt.status,'FINALIZED');
      assert.equal(receipt.execution,'FINISHED_WITH_RETURN');
    }
    for (const key of ['region','day','revision','count','m6_plus','peak_milli','digest'])
      assert.equal(archive.report[key], proof[key]);
    assert.equal(archive.report.events.length, archive.report.count);
    assert.equal(createHash('sha256').update(JSON.stringify(archive.report.events)).digest('hex'), proof.digest);
  });
}
