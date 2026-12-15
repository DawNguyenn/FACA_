// Read-only integration checks. No HTTP server, cron jobs or writes.
const assert = require('node:assert/strict');
const { poolPromise } = require('../src/config/db');
const { listRequests } = require('../src/controllers/npiRequestController');
const { getInventoryLotsPaginated } = require('../src/controllers/warehouseDataController');
const { getSummary } = require('../src/controllers/dashboardController');
const { getInventoryTransactions } = require('../src/controllers/pickingRequestController');
const { getReports } = require('../src/controllers/errorController');

async function run() {
  const pool = await poolPromise;
  try {
    const user = { user_id: 2147483646 };
    async function read(handler, query) {
      let status = 200;
      let response;
      await handler({ query, user, app: { get: () => pool } }, {
        status(code) { status = code; return this; },
        json(value) { response = value; },
      });
      assert.equal(status, 200, response?.message);
      assert.equal(response.success, true);
      console.log('PASS', handler.name || query.queue || 'summary');
      return response;
    }
    const summary = await read(getSummary, {});
    assert.ok(Number.isInteger(summary.data.lowStock));
    const lots = await read(getInventoryLotsPaginated, { lowStock: '1', page: 1, pageSize: 15 });
    assert.equal(lots.pagination.totalItems, summary.data.lowStock);
    assert.ok(lots.data.every(row => row.StockQty >= 0 && row.StockQty <= 10));
    for (const queue of ['dashboard', 'mine']) {
      const page = await read(listRequests, { queue, page: 1, pageSize: 15, keyword: 'TEST%_' });
      assert.ok(page.data.length <= 15 && page.data.every(row => row.RequesterUserID === user.user_id));
      assert.ok(Number.isInteger(page.overdueSla));
    }
    const reports = await read(getReports, { category: 'All', page: 1, pageSize: 15 });
    assert.ok(reports.data.length <= 15 && Number.isInteger(reports.recent));
    for (const filter of [{ trace: 'TEST-CHECK-ONLY' }, { lotRecordId: '2147483646' }]) {
      const page = await read(getInventoryTransactions, { ...filter, page: 1, limit: 15 });
      assert.equal(page.pagination.pageSize, 15);
    }
  } finally {
    await pool.close();
  }
}
run().catch(error => { console.error(error.message); process.exitCode = 1; });
