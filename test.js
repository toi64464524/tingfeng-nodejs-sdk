const { Client } = require('./index');
const { TF_BASE_URL, TF_API_KEY_ID, TF_API_SECRET } = process.env;
const client = new Client(TF_BASE_URL, TF_API_KEY_ID, TF_API_SECRET);

async function main() {
  if (!process.env.TF_TEST_HEADERS || !TF_BASE_URL.startsWith('http://127.0.0.1:')) throw Error('仅允许本机测试');
  console.log((await client.app()).app.id);
  const address = '0x1111111111111111111111111111111111111111', height = '12345';
  await client.events();
  let page = await client.addresses(25);
  if (page.next_after_id) page = await client.addresses(25, page.next_after_id);

  const basis = { height };
  const { monitor } = await client.createAddress({ address, effective_basis: basis, custom_reference: '客户-42',
    rule_mode: 'custom', event_codes: ['ethereum.usdt.income'],
    event_options: { [Client.MIN_INCOME_USD]: "0.10", transaction_types: [Client.TRANSACTION_NORMAL] } });
  const key = monitor.id;
  const detail = (await client.address(key)).monitor;
  const paused = (await client.updateAddress(key, {
    rule_version: detail.rule_version, rule_mode: 'inherit', expires_at: '2030-01-01T00:00:00.000Z', event_options: { [Client.MIN_INCOME_USD]: '0.25' }, own_state: 'paused', effective_basis: basis
  })).monitor;
  await client.deleteAddress(key, { rule_version: paused.rule_version, effective_basis: basis });
  const assert = require('node:assert/strict');
  await assert.rejects(client.address('missing'), { status: 404 });
  const headers = JSON.parse(process.env.TF_TEST_HEADERS), body = Buffer.from(process.env.TF_TEST_BODY);
  const { verifyWebhook } = require('./index');
  const batch = verifyWebhook(process.env.TF_WEBHOOK_KEY_ID, process.env.TF_WEBHOOK_SECRET, headers, body);
  assert.deepEqual(batch.notifications.map(n => n.event[Client.AMOUNT_USD]), ['0.123456789123456789', null]);
  assert.deepEqual(batch.notifications.map(n => n.transaction_type), [Client.TRANSACTION_NORMAL, Client.TRANSACTION_INTERNAL]);
  assert.equal(batch.request_id, 'batch1');
  assert.throws(() => verifyWebhook('hook_demo', process.env.TF_WEBHOOK_SECRET, headers, Buffer.concat([body, Buffer.from(' ')])));
}
main().catch(err => {
  console.error(err.status || '请求失败', err.message);
  process.exitCode = 1;
});
