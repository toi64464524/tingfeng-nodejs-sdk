# 听风商户 SDK · Node.js

适用 OpenAPI v1，SDK 版本 v1.0.0。用于商户服务端管理一个应用的监控地址、接收 Webhook。首次接入先运行只读示例，看到本应用的 `app_` 编号后再添加地址。

[在线接口手册](API.md) · [六链事件字典](API.md#5-六链完整事件码) · [交易类型筛选](API.md#只接收指定的收款)

## 1. 接入准备

Node.js 18+，仅使用内置模块。在业务项目目录安装。

```bash
npm install https://github.com/toi64464524/tingfeng-nodejs-sdk/archive/9569bcff03fe8928c0ab664029e6e18ce2cea5b6.tar.gz
```

安装后用 `require('@tingfeng/merchant')` 导入。运行本仓库的示例时可直接加载 `./index`。

在商户中心创建并启用应用，选择链和监听事件，配置 HTTPS 回调地址。平台启用 IP 白名单校验时，需放行服务器出口 IP。无论是否校验 IP，请求都必须签名。每个应用属于一条链，同一个 EVM 地址在 ETH 与 BSC 上需要两套应用配置。

环境变量 | 到哪里取 | 用途
---|---|---
`TF_BASE_URL` | 正式环境 `https://tingfeng-api.te-dd.com` | 只填根域名，SDK 自动加 `/api/v1`
`TF_API_KEY_ID` | 应用详情中的 OpenAPI Key ID | 请求身份
`TF_API_SECRET` | 同一应用的 API Secret | 发送请求时计算签名
`TF_WEBHOOK_KEY_ID` | 同一应用的 Webhook Key ID | 接收回调时核对身份
`TF_WEBHOOK_SECRET` | 同一应用的 Webhook Secret | 校验回调正文

只读查询需要前三项。服务端进程通过环境变量读取配置。`.env.example` 仅列出变量名，SDK 不自动加载文件。以下是临时终端的示意写法，请替换占位符。部署时通过服务端密钥管理注入，避免写入 Git、客户端或日志。

```bash
export TF_BASE_URL='https://tingfeng-api.te-dd.com'
export TF_API_KEY_ID='<OpenAPI Key ID>'
export TF_API_SECRET='<API Secret>'
export TF_WEBHOOK_KEY_ID='<Webhook Key ID>'
export TF_WEBHOOK_SECRET='<Webhook Secret>'
```

Windows PowerShell 使用 `$env:TF_BASE_URL = 'https://tingfeng-api.te-dd.com'`，其余四项同理。

## 2. 第一次请求

克隆 [SDK 仓库](https://github.com/toi64464524/tingfeng-nodejs-sdk) 后可在仓库根目录运行 `node example.js`。使用 npm 安装的业务项目可直接运行下方代码。示例只查应用信息，不修改监控地址。

```javascript
const { Client } = require('@tingfeng/merchant');
const { TF_BASE_URL, TF_API_KEY_ID, TF_API_SECRET } = process.env;
const client = new Client(TF_BASE_URL, TF_API_KEY_ID, TF_API_SECRET);

async function main() {
  console.log((await client.app()).app.id);
}
main().catch(err => {
  console.error(err.status || '请求失败', err.message);
  process.exitCode = 1;
});
```

正常输出为本应用的业务编号，例如 `app_demo`。SDK 已解开最外层 `data`，无需再取一次。

## 3. 接口速查

方法 | HTTP 路径 | 参数与成功结果
---|---|---
`app` | `GET /api/v1/app` | 无参数，返回 `app`，含 `id`、`chain`、`remaining_count`、`event_codes` 等
`events` | `GET /api/v1/events` | 无参数，返回 `implemented_enabled_event_codes`。只返回本应用所在链已选且平台已启用的事件
`addresses` | `GET /api/v1/addresses` | `limit` 取 1–100，首页游标为空。返回 `items`、`next_after_id`
`address` | `GET /api/v1/addresses/{id}` | 传 `monitor_` 业务编号，返回 `monitor`
`createAddress` | `POST /api/v1/addresses` | 传创建对象，201 返回 `monitor`
`updateAddress` | `PATCH /api/v1/addresses/{id}` | 传编号及修改对象，返回新版本 `monitor`
`deleteAddress` | `DELETE /api/v1/addresses/{id}` | 默认无正文，版本可选，返回 `monitor` 删除结果
[`batchCreateAddresses`](#批量添加) | `POST /api/v1/addresses/batch` | 批量添加（`create`）
[`batchUpdateAddresses`](#批量修改) | `POST /api/v1/addresses/batch` | 批量修改（`update`）
[`batchDeleteAddresses`](#批量删除) | `POST /api/v1/addresses/batch` | 批量删除（`delete`）
[`batchQueryAddresses`](#批量查询) | `POST /api/v1/addresses/batch` | 批量查询（`query`）
`batchAddresses` | `POST /api/v1/addresses/batch` | 每批 1–50 项，按原顺序返回 `results`

地址上限取系统基础额度、管理员设置额度、最近一次成功购买的套餐额度中的最大值。新增或恢复时名额不足会返回 409。详见 [地址额度与监听规则](API.md)。

### 批量操作

[批量添加](#批量添加) · [批量修改](#批量修改) · [批量删除](#批量删除) · [批量查询](#批量查询)

四个方法均调用 `POST /api/v1/addresses/batch`。直接传入列表即可，SDK 自动填写 `action` 并签名。下方返回示例按 JSON 展示 SDK 已解包的结果，无需再读取 `data`。

每个请求只操作同一应用的 **1–50 项**，按输入顺序独立执行。下面四个例子互相独立，使用前请将 `monitor_A`、`monitor_B` 换成创建时返回的监控编号。返回示例只展示相关字段。

**先检查 `failed`，再逐项读取 `results`。** `index` 从 0 开始，对应提交的列表位置。添加成功为 201，其他成功为 200。成功项含 `monitor`，失败项含 `message`。即使 HTTP 为 200，也可能只有部分成功。成功项会保留，请只重试需要处理的失败项。超时或遇到 503 时，先核对地址状态。

#### 批量添加

每项只需提供链上地址。第二项额外设置最低收款 5 美元、最低支出 2.50 美元。请保存成功项返回的 `monitor.id`，后续操作使用该编号。

**请求示例**

```js
const result = await client.batchCreateAddresses([
    {"address": "0x1111111111111111111111111111111111111111"},
    {"address": "0x2222222222222222222222222222222222222222", "min_income_usd": "5", "min_expense_usd": "2.50"}
]);
```

**返回示例**

```json
{
  "succeeded": 2,
  "failed": 0,
  "results": [
    {"index": 0, "status": 201, "monitor": {"id": "monitor_A", "rule_version": "1"}},
    {"index": 1, "status": 201, "monitor": {"id": "monitor_B", "rule_version": "1"}}
  ]
}
```

#### 批量修改

每项传 `id` 和至少一个修改字段。示例暂停 A，恢复 B 并将最低收款改为 1 美元、最低支出改为 2.50 美元。可为每项传 `rule_version` 防止覆盖并发修改。

**请求示例**

```js
const result = await client.batchUpdateAddresses([
    {"id": "monitor_A", "own_state": "paused"},
    {"id": "monitor_B", "own_state": "active", "min_income_usd": "1", "min_expense_usd": "2.50"}
]);
```

**返回示例**

```json
{
  "succeeded": 2,
  "failed": 0,
  "results": [
    {"index": 0, "status": 200, "monitor": {"id": "monitor_A", "own_state": "paused", "rule_version": "2"}},
    {"index": 1, "status": 200, "monitor": {"id": "monitor_B", "own_state": "active", "rule_version": "3"}}
  ]
}
```

#### 批量删除

**删除不可恢复。** 需要日后恢复时请用批量修改暂停。每项传 `id`，可选 `rule_version`。本例 A 已删除，B 未找到，请核对 B 的编号和所属应用，勿重复删除 A。

**请求示例**

```js
const result = await client.batchDeleteAddresses([
    {"id": "monitor_A"},
    {"id": "monitor_B"}
]);
```

**返回示例**

```json
{
  "succeeded": 1,
  "failed": 1,
  "results": [
    {"index": 0, "status": 200, "monitor": {"id": "monitor_A", "deleted": true, "rule_version": "2"}},
    {"index": 1, "status": 404, "message": "监控地址不存在"}
  ]
}
```

#### 批量查询

每项只传 `id`。返回地址详情，按 `index` 对应原列表。需要版本校验时，使用本次读到的 `rule_version`。

**请求示例**

```js
const result = await client.batchQueryAddresses([
    {"id": "monitor_A"},
    {"id": "monitor_B"}
]);
```

**返回示例**

```json
{
  "succeeded": 2,
  "failed": 0,
  "results": [
    {"index": 0, "status": 200, "monitor": {"id": "monitor_A", "own_state": "active", "rule_version": "1", "display_address": "0x1111111111111111111111111111111111111111"}},
    {"index": 1, "status": 200, "monitor": {"id": "monitor_B", "own_state": "paused", "rule_version": "2", "display_address": "0x2222222222222222222222222222222222222222"}}
  ]
}
```

[HTTP 请求与响应原文](API.md#批量操作) · [各事件的完整回调 JSON](API.md#5-六链完整事件码)

## 4. 添加地址

将示例中的地址变量设为对应链的主网地址，使用上文初始化的客户端。下面的调用会创建一条真实监控。

```javascript
const {monitor} = await client.createAddress(address);
```

默认从当前链头开始，永不过期。`event_codes`、`transaction_types`、`min_income_usd` 和 `min_expense_usd` 都是可选的顶层字段，默认跟随应用事件，金额不限，监听应用允许的所有交易类型。保存返回的监控编号。若要限制事件、交易类型或金额，可改传创建对象，见 [完整示例](API.md#只接收指定的收款)。

`expires_at` 传未来的 Unix 秒级整数，如 `1893456000`。创建时不传、传 `null` 或空字符串均为永久。修改时省略保留原值，传空取消到期时间。

最低收款 `min_income_usd` 和最低支出 `min_expense_usd` 分别过滤转入和转出。单独修改最低支出可传 `{"min_expense_usd":"2.50"}`，传字符串 "0" 取消对应门槛，详见[美元门槛与估值](API.md#收支门槛与回调估值)。

### 可选操作：暂停

仅需停止监听时执行下面的代码。恢复时将 `paused` 改成 `active`。

```javascript
await client.updateAddress(monitor.id, {own_state: 'paused'});
```

`rule_version` 是地址设置的版本号，用于防止并发修改互相覆盖。修改和删除时版本均可省略，SDK 直接发送一次请求。服务端按当前版本写入，同一字段以后提交成功的值为准。如需防止覆盖，显式传入编辑前的版本。冲突返回 409，不会自动重试。删除后不能在同一应用重新添加相同地址。分页查询时将上一页的 `next_after_id` 原样传入下一次请求，为 null 时结束。

### 删除地址（不可恢复）

确认不再使用该地址后，传入监控业务编号。默认请求正文为零字节。

```javascript
await client.deleteAddress(id);
```

## 5. 接收 Webhook

把下面的验签代码放入商户的 HTTP POST 处理器。`headers` 来自 `req.headers`，`body` 是原始 Buffer。Express 可在回调路由单独使用 `express.raw({type:"application/json"})`，放在 JSON 解析器之前。 不要先把 JSON 解析再序列化。网关或框架应拒绝重复的签名头。

```javascript
const { verifyWebhook } = require('@tingfeng/merchant');
const batch = verifyWebhook(process.env.TF_WEBHOOK_KEY_ID, process.env.TF_WEBHOOK_SECRET, headers, body);
```

验签使用独立的 Webhook 凭证。SDK 检查 Key ID、时间戳与本机相差不超过 300 秒、nonce、HMAC 和批次编号。请同步服务器时钟。验签失败或正文无效时拒绝请求，切勿执行业务。

1. 核对 `batch.app_id` 与本地应用一致。批次的 `request_id` 用于跟踪一次投递。
2. 遍历 `notifications`，按应用和 `notification_id` 建唯一约束。写入通知与业务变更应使用同一事务，重复事件跳过。同笔交易可能同时有转入和转出，不能只用交易哈希去重。
3. 批次全部可靠落库或写入持久队列后返回 HTTP 204。暂时无法保存时返回 5xx。SDK 不保存 nonce 或业务去重记录。

### 代币授权与撤销

ETH、BSC 的 USDT/USDC 及 TRON 的 USDT 沿用原有事件码。验签后逐条读取 `match_role` 和 `event.event_data.action`。持有人收到 `approval`，被授权方收到 `approval_received`。两者都可能表示撤销。

例如 `approve(0)` 匹配成功时返回 `revoke`。代扣 `transferFrom` 附带的额度更新即使归零也不会单独触发授权通知。旧回调缺少动作时保留为未知。

[判定规则及完整回调](API.md#approval-rules) · [ETH](webhooks/ethereum.md#ethereum-usdt-approval) · [BSC](webhooks/bsc.md#bsc-usdt-approval) · [TRON](webhooks/tron.md#tron-usdt-approval)

```js
for (const item of batch.notifications) {
  if (!/^(ethereum|bsc|tron)\.usd[tc]\.approval(_received)?$/.test(item.event_code)) continue;
  const action = item.event.event_data?.[Client.APPROVAL_ACTION];
  const owner = item.match_role === Client.MATCH_ROLE_OWNER;
  let label = '未知授权动作';
  if (action === Client.APPROVAL_APPROVE) label = owner ? '发起授权' : '接受授权';
  if (action === Client.APPROVAL_REVOKE) label = owner ? '撤销授权' : '授权被撤销';
  console.log(label);
}
```

### TRON 提取本金和领取奖励

两种操作共用 `tron.staking.withdraw`。验签通过后逐条读取 `event.event_data.withdraw_type`，按 `notification_id` 去重。

| 类型 | 含义 | 回调中的原始金额 | 折算为 TRX |
|---|---|---|---|
| `principal` | 提取已到期的解质押本金 | `"2000000000000"` SUN | 2,000,000 |
| `reward` | 领取投票奖励 | `"26954855371"` SUN | 26,954.855371 |

旧版的本金回调可能没有类型。请参考[合约对照表和两份完整回调](webhooks/tron.md#tron-staking-withdraw)核对 `contract_type`。以下示例保留原始金额，缺失或未知的类型单独输出。

```javascript
const { Client } = require('@tingfeng/merchant');
const labels = new Map([
  [Client.WITHDRAW_PRINCIPAL, '提取本金'],
  [Client.WITHDRAW_REWARD, '领取奖励'],
]);
for (const item of batch.notifications) {
  if (item.event_code !== Client.TRON_STAKING_WITHDRAW) continue;
  const kind = item.event.event_data?.[Client.WITHDRAW_TYPE];
  console.log(labels.get(kind) ?? '未知提取类型', item.event.amount_units, 'SUN');
}
```

### TRON 账户激活

已有订阅自动覆盖两个方向，不用新增事件码。只关心新账户时，筛选 `match_role == "subject"`。验签并核对应用后，按 `app_id` 和 `notification_id` 去重。两个地址都受监控时，同一激活事件可匹配两条通知，可能分批送达。

| `match_role` | 含义 | 激活费用 |
|---|---|---|
| `sender` | 发起激活，匹配付款地址 | 读取 `event.event_data.activation_fee_sun`，单位 SUN，十进制字符串。字段缺失表示无法确认金额 |
| `subject` | 被激活，匹配新账户 | 不返回激活费 |

[查看完整双向 Webhook 与 2.1 TRX 支出拆分](webhooks/tron.md#tron-account-activate)。以下示例接在上方验签成功之后。

```javascript
const { Client } = require('@tingfeng/merchant');
for (const item of batch.notifications) {
  if (item.event_code !== Client.TRON_ACCOUNT_ACTIVATE) continue;
  if (item.match_role === Client.MATCH_ROLE_SENDER) {
    const fee = item.event.event_data?.[Client.ACTIVATION_FEE_SUN];
    console.log('发起激活', fee == null ? '费用未知' : fee + ' SUN');
  } else if (item.match_role === Client.MATCH_ROLE_SUBJECT) {
    console.log('被激活');
  }
}
```

## 6. 排错

捕获 `ApiError`，读取 `err.status` 和 `err.message`。网络错误和超时会使 Promise 拒绝。 请求超时设置为 10 秒，SDK 不自动重试写操作。遇到超时先查询是否已经生效。

状态 | 检查项
---|---
401 | 应用与商户状态、出口 IP 白名单、API 密钥是否匹配、服务器时钟
404 | 地址编号和所属应用是否一致，地址是否已删除
409 | 地址重复、地址名额不足或版本冲突。版本冲突时先查详情
422 | 核对地址校验码、所属链、秒级到期时间、事件和版本
429 | 降低请求频率，重试时重新调用 SDK 生成新签名
5xx | 保存错误时间及状态码，稍后核实写入结果。不要记录密钥

## 7. 本地自测

下列命令在 SDK 源码仓库根目录执行，需要 Python 3.10+ 和当前语言运行环境。Windows 可把 `python` 换成 `py -3`。工具使用本机回环地址、临时密钥和合成数据，不需要商户账号。

```bash
python tests/mock.py node test.js
```

看到 `PASS` 即通过。覆盖八个接口、第二页游标、404、随机 nonce、原始正文签名、Webhook 正常及篡改验证。更多事件对象和签名样例见 [接口手册](API.md)。
