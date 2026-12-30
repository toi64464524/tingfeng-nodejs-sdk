const { Client } = require('./index');
const { TF_BASE_URL, TF_API_KEY_ID, TF_API_SECRET } = process.env;
const client = new Client(TF_BASE_URL, TF_API_KEY_ID, TF_API_SECRET);

async function main() {
  if (!process.env.TF_TEST_HEADERS || !TF_BASE_URL.startsWith('http://127.0.0.1:')) throw Error('仅允许本机测试');
  console.log((await client.app()).app.id);
  const address = '0x1111111111111111111111111111111111111111';
  await client.events();
  let page = await client.addresses(25);
  if (page.next_after_id) page = await client.addresses(25, page.next_after_id);

  const createResult = await client.batchCreateAddresses([
      {"address": "0x1111111111111111111111111111111111111111"},
      {"address": "0x2222222222222222222222222222222222222222", "min_income_usd": "5", "min_expense_usd": "2.50"}
  ]);
  if (createResult.results[1].status !== 201) throw Error('batchCreateAddresses 返回异常');
  const updateResult = await client.batchUpdateAddresses([
      {"id": "monitor_A", "own_state": "paused"},
      {"id": "monitor_B", "own_state": "active", "min_income_usd": "1", "min_expense_usd": "2.50"}
  ]);
  if (updateResult.results[1].status !== 200) throw Error('batchUpdateAddresses 返回异常');
  const deleteResult = await client.batchDeleteAddresses([
      {"id": "monitor_A"},
      {"id": "monitor_B"}
  ]);
  if (deleteResult.results[1].status !== 404) throw Error('batchDeleteAddresses 返回异常');
  const queryResult = await client.batchQueryAddresses([
      {"id": "monitor_A"},
      {"id": "monitor_B"}
  ]);
  if (queryResult.results[1].status !== 200) throw Error('batchQueryAddresses 返回异常');
  const batchResult = await client.batchAddresses('query', [{id:'monitor_A'}, {id:'monitor_B'}]);
  if (batchResult.results[1].status !== 404) throw new Error('分项错误丢失');
  await client.createAddress(address);
  await client.updateAddress('monitor_X', {expires_at:1893456000,min_income_usd:'1', min_expense_usd:'2.50',transaction_types:['normal']});
  await client.deleteAddress('monitor_X');
  const { monitor } = await client.createAddress({ address, custom_reference: '客户-42',
    event_codes: ['ethereum.usdt.income'],
    [Client.MIN_INCOME_USD]: "0.10", [Client.MIN_EXPENSE_USD]: "2.50", transaction_types: [Client.TRANSACTION_NORMAL] });
  const key = monitor.id;
  const detail = (await client.address(key)).monitor;
  const paused = (await client.updateAddress(key, {
    rule_version: detail.rule_version, rule_mode: 'inherit', expires_at: '2030-01-01T00:00:00.000Z', [Client.MIN_INCOME_USD]: '0.25', [Client.MIN_EXPENSE_USD]: '2.50', own_state: 'paused'
  })).monitor;
  await client.deleteAddress(key, { rule_version: paused.rule_version });
  const assert = require('node:assert/strict');
  await assert.rejects(client.address('missing'), { status: 404 });
  const headers = JSON.parse(process.env.TF_TEST_HEADERS), body = Buffer.from(process.env.TF_TEST_BODY);
  const { verifyWebhook } = require('./index');
  const batch = verifyWebhook(process.env.TF_WEBHOOK_KEY_ID, process.env.TF_WEBHOOK_SECRET, headers, body);
  assert.deepEqual(batch.notifications.slice(0, 2).map(n => n.event[Client.AMOUNT_USD]), ['0.123456789123456789', null]);
  assert.deepEqual(batch.notifications.slice(0, 2).map(n => n.transaction_type), [Client.TRANSACTION_NORMAL, Client.TRANSACTION_INTERNAL]);
  assert.equal(batch.request_id, 'batch1');
  const [sender, subject, principal, reward] = batch.notifications.slice(2);
  batch.notifications.slice(6).forEach((item, i) => {
    assert.equal(item.match_role, i < 2 ? Client.MATCH_ROLE_OWNER : Client.MATCH_ROLE_SPENDER);
    assert.equal(item.event.event_data[Client.APPROVAL_ACTION], i % 2 ? Client.APPROVAL_REVOKE : Client.APPROVAL_APPROVE);
  });
  assert.equal(reward.event_code, Client.TRON_STAKING_WITHDRAW);
  assert.equal(principal.event.event_data[Client.WITHDRAW_TYPE], Client.WITHDRAW_PRINCIPAL);
  assert.equal(reward.event.event_data[Client.WITHDRAW_TYPE], Client.WITHDRAW_REWARD);
  assert.equal(reward.event.amount_units, '26954855371');
  assert.equal(sender.event_code, Client.TRON_ACCOUNT_ACTIVATE);
  assert.equal(sender.match_role, Client.MATCH_ROLE_SENDER);
  assert.equal(subject.match_role, Client.MATCH_ROLE_SUBJECT);
  assert.equal(sender.event.event_data[Client.ACTIVATION_FEE_SUN], '1000000');
  assert.equal(subject.event.event_data[Client.ACTIVATION_FEE_SUN], undefined);
  assert.throws(() => verifyWebhook('hook_demo', process.env.TF_WEBHOOK_SECRET, headers, Buffer.concat([body, Buffer.from(' ')])));
}
main().catch(err => {
  console.error(err.status || '请求失败', err.message);
  process.exitCode = 1;
});
