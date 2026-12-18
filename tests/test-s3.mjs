/* Golden SigV4 results from botocore.auth.S3SigV4Auth at the same fixed instant.
   No credentials or network required. */
import { strict as assert } from 'node:assert';
globalThis.Zen = {};
await import('../src/91-s3.js');
const { sign, destination } = Zen.s3;
const now = new Date('2026-04-14T10:20:30Z');
const cfg = { endpoint: 'https://s3.us-east-1.amazonaws.com', region: 'us-east-1', bucket: 'bucket', access: 'ASDF', secret: 'TEST' };
const get = await sign({ ...cfg, virtual: true }, { key: 'test.txt' }, now);
assert.equal(get.url, 'https://bucket.s3.us-east-1.amazonaws.com/test.txt');
assert.equal(get.headers.authorization.split('Signature=')[1], 'a789e93deb87e6f34405d3b20ed57dda997035d1f68f38e44bdf763977459500');

const local = { ...cfg, token: 'SESSION+/=', endpoint: 'http://127.0.0.1:9000' };
const put = await sign(local, { key: "项目/预算 !()'*+%#.xlsx", body: new Blob(['content']) }, now);
assert.equal(put.url, 'http://127.0.0.1:9000/bucket/%E9%A1%B9%E7%9B%AE/%E9%A2%84%E7%AE%97%20%21%28%29%27%2A%2B%25%23.xlsx');
assert.equal(put.method, 'PUT');
assert.equal(put.headers['if-none-match'], '*');
assert.equal(put.headers.authorization.split('Signature=')[1], '4878b2081e15c5aea7fea6bf96ebc3024f026255364d6aa412f2b0181e32d259');

const list = await sign({ ...local, endpoint: 'https://unit.r2.cloudflarestorage.com', region: 'auto' },
  { query: { 'list-type': '2', 'max-keys': '50', prefix: '季度/', 'continuation-token': 'a+/=' } }, now);
assert.equal(list.headers.authorization.split('Signature=')[1], '571162e929932dad79e797bbdb5dee3bc58306e7ffc8c205ce901dcbb2e26897');
assert.equal(destination(cfg, '/a//b').path, '/bucket//a//b');
for (const endpoint of ['http://bucket.example', 'http://localhost.example', 'https://test@host', 'https://host/bucket', 'https://host?query', 'file:///']) {
  assert.throws(() => destination({ ...cfg, endpoint }, 'key'));
}
for (const key of ['', 'a/./b', 'a/../b', 'x'.repeat(1025), 'a\nb']) assert.throws(() => destination(cfg, key));
await assert.rejects(sign(cfg, { body: new Blob() }));
console.log('S3 signatures match botocore GET, PUT and ListObjectsV2. URL and key checks passed.');
