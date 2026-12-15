const { Client } = require('./index');
const { TF_BASE_URL, TF_API_KEY_ID, TF_API_SECRET } = process.env;
const client = new Client(TF_BASE_URL, TF_API_KEY_ID, TF_API_SECRET);

async function main() {
  console.log((await client.app()).app.id);
}
main().catch(err => {
  console.error(err.status || '请求失败', err.message);
  process.exitCode = 1;
});
