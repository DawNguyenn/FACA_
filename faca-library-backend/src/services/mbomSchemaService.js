const fs = require('fs');
const path = require('path');

function splitBatches(script) {
  const lines = String(script).split(/\r?\n/);
  const batches = [];
  let current = [];

  for (const line of lines) {
    if (/^\s*GO\s*$/i.test(line)) {
      const joined = current.join('\n').trim();
      if (joined) batches.push(joined);
      current = [];
    } else {
      current.push(line);
    }
  }
  const last = current.join('\n').trim();
  if (last) batches.push(last);
  return batches;
}

async function ensureMbomSchema(pool) {
  const sqlFile = path.resolve(__dirname, '..', 'sql', 'mbom_schema.sql');
  let script;
  try {
    script = fs.readFileSync(sqlFile, 'utf8');
  } catch (err) {
    console.warn('⚠️  Không tìm thấy file schema MBOM:', err.message);
    return;
  }

  const batches = splitBatches(script);
  let hasError = false;

  for (const batch of batches) {
    try {
      await pool.request().query(batch);
    } catch (err) {
      hasError = true;
      console.warn('⚠️  Bỏ qua batch schema MBOM:', err.message);
    }
  }

  if (!hasError) {
    console.log('✅ Schema MBOM (MbomConfigs, MbomItems, MbomProcesses) đã sẵn sàng.');
  }
}

module.exports = { ensureMbomSchema, splitBatches };