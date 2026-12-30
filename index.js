'use strict';
const { createHash, createHmac, randomBytes, timingSafeEqual } = require('node:crypto');
const hash = b => createHash('sha256').update(b).digest('hex');
const sign = (secret, text) => createHmac('sha256', secret).update(text).digest('hex');
const now = () => Math.floor(Date.now() / 1000);

function id(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(value)) throw Error('编号无效');
  return value;
}

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

class Client {
  static MIN_INCOME_USD = "min_income_usd";
  static MIN_EXPENSE_USD = "min_expense_usd";
  static AMOUNT_USD = "amount_usd";
  static TRON_ACCOUNT_ACTIVATE = "tron.account.activate";
  static MATCH_ROLE_SENDER = "sender";
  static MATCH_ROLE_SUBJECT = "subject";
  static ACTIVATION_FEE_SUN = "activation_fee_sun";
  static TRON_STAKING_WITHDRAW = "tron.staking.withdraw";
  static WITHDRAW_TYPE = "withdraw_type";
  static WITHDRAW_PRINCIPAL = "principal";
  static WITHDRAW_REWARD = "reward";
  static APPROVAL_ACTION = "action";
  static APPROVAL_APPROVE = "approve";
  static APPROVAL_REVOKE = "revoke";
  static MATCH_ROLE_OWNER = "owner";
  static MATCH_ROLE_SPENDER = "spender";
  static TRANSACTION_NORMAL = 'normal';
  static TRANSACTION_INTERNAL = 'internal';

  #origin; #key; #secret;
  constructor(baseUrl, keyId, secret) {
    const u = new URL(baseUrl);
    if (!secret || u.username || u.password || u.pathname !== '/' || u.search || u.hash ||
        !(u.protocol === 'https:' || (u.protocol === 'http:' && u.hostname === '127.0.0.1'))) {
      throw Error('请检查服务地址及密钥');
    }
    this.#origin = u.origin;
    this.#key = id(keyId);
    this.#secret = secret;
  }

  async #request(method, path, payload) {
    const target = '/api/v1/' + path;
    const body = payload === undefined ? '' : JSON.stringify(payload);
    const ts = String(now()), nonce = randomBytes(16).toString('hex');
    const input = ['TINGFENG-API-V1', this.#key, ts, nonce, method, target, hash(body)].join('\n');
    const res = await fetch(this.#origin + target, {
      method, redirect: 'manual', signal: AbortSignal.timeout(10000),
      body: method === 'GET' ? undefined : body,
      headers: {
        'Content-Type': 'application/json',
        'X-Tingfeng-Key-Id': this.#key, 'X-Tingfeng-Timestamp': ts,
        'X-Tingfeng-Nonce': nonce, 'X-Tingfeng-Signature': sign(this.#secret, input)
      }
    });
    let result;
    try { result = await res.json(); }
    catch { throw new ApiError(res.status, '响应不是 JSON'); }
    if (!res.ok || !result?.data || typeof result.data !== 'object' || Array.isArray(result.data)) {
      throw new ApiError(res.status, result?.message || '请求失败');
    }
    return result.data;
  }

  app() { return this.#request('GET', 'app'); }
  events() { return this.#request('GET', 'events'); }
  addresses(limit = 25, afterId = '') {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw Error('limit 应为 1–100');
    return this.#request('GET', 'addresses?limit=' + limit + (afterId ? '&after_id=' + id(afterId) : ''));
  }
  address(key) { return this.#request('GET', 'addresses/' + id(key)); }
  batchCreateAddresses(items) { return this.batchAddresses('create', items); }
  batchUpdateAddresses(items) { return this.batchAddresses('update', items); }
  batchDeleteAddresses(items) { return this.batchAddresses('delete', items); }
  batchQueryAddresses(items) { return this.batchAddresses('query', items); }
  batchAddresses(action, items) { return this.#request('POST', 'addresses/batch', {action, items}); }
  createAddress(data) {
    return this.#request('POST', 'addresses', typeof data === 'string' ? {address: data} : data);
  }
  async updateAddress(key, data) { return this.#request('PATCH', 'addresses/' + id(key), data); }
  async deleteAddress(key, data) { return this.#request('DELETE', 'addresses/' + id(key), data); }
}

// body 是未经 JSON 中间件处理的 Buffer。
function verifyWebhook(keyId, secret, headers, body) {
  const h = new Headers(headers);
  const get = name => h.get('X-Tingfeng-' + name) || '';
  const ts = get('Timestamp'), nonce = get('Nonce');
  if (!secret || !Buffer.isBuffer(body) || id(keyId) !== get('Key-Id') ||
      !/^\d{1,10}$/.test(ts) || Math.abs(now() - Number(ts)) > 300 || !/^[a-f0-9]{32}$/.test(nonce)) {
    throw Error('回调标识或时间无效');
  }
  const expected = Buffer.from('v1=' + sign(secret, ['v1', ts, nonce, hash(body)].join('\n')));
  const actual = Buffer.from(get('Signature'));
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) throw Error('回调签名无效');
  const data = JSON.parse(body.toString('utf8'));
  if (data.request_id !== id(get('Request-Id')) || !Array.isArray(data.notifications)) throw Error('回调批次无效');
  return data;
}
module.exports = { Client, ApiError, verifyWebhook };
