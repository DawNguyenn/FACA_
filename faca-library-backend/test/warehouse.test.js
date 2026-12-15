const test = require('node:test');
const assert = require('node:assert/strict');
const { ROLES } = require('../src/utils/roles');

// Isolate this test file from the production connection and notification service.
const sql = require('mssql');
function fake(path, exports) {
  const id = require.resolve(path);
  require.cache[id] = { id, filename: id, loaded: true, exports };
}
class Transaction {
  constructor(pool) { this.pool = pool; }
  async begin() { this.pool.events.push('begin'); }
  async commit() { this.pool.events.push('commit'); }
  async rollback() { this.pool.events.push('rollback'); }
}
class Request {
  constructor(tx) { this.pool = tx.pool; }
  input() { return this; }
  async query(query) { return this.pool.execute(query); }
}
fake('mssql', { ...sql, Request, Transaction });
fake('../src/config/db', { sql: require('mssql'), poolPromise: Promise.resolve({}) });
fake('../src/services/notificationService', {});
const { warehouseConfirmRequest } = require('../src/controllers/npiRequestController');

async function simulate({ status = 'PENDING_WAREHOUSE', available = 10, affected = 1, lines } = {}) {
  const events = [];
  const pool = {
    events,
    execute(query) {
      if (query.includes('FROM dbo.NPI_MaterialRequests WITH (UPDLOCK, HOLDLOCK)')) {
        events.push('header');
        return { recordset: [{ Status: status }] };
      }
      if (query.includes('FROM dbo.NPI_MaterialRequestLines')) {
        return { recordset: lines ?? [{ LineID: 1, STT: 1, MaterialID: 2, Quantity: 4 }] };
      }
      if (query.includes('UPDATE dbo.NPI_MaterialRequestLines')) return {};
      if (query.includes('FROM dbo.InventoryLots WITH (UPDLOCK, HOLDLOCK)')) {
        events.push('lot');
        if (available === null) return { recordset: [] };
        return { recordset: [{ StockQty: available, InventoryLotID: 10, LotCode: 'TEST' }] };
      }
      if (query.includes('SET StockQty = StockQty - @Qty') && query.includes('StockQty >= @Qty')) {
        events.push('deduct');
        return { rowsAffected: [affected] };
      }
      if (query.includes('INSERT INTO dbo.InventoryTransactions')) events.push('journal');
      throw new Error('Unexpected query');
    },
  };
  let code;
  await warehouseConfirmRequest({
    app: { get: () => pool }, params: { id: 1 }, body: {}, user: { id: 2, role_id: ROLES.WAREHOUSE },
  }, { status(value) { code = value; return this; }, json() {} });
  return { code, events };
}

test('a completed NPI cannot be issued again', async () => {
  assert.deepEqual(await simulate({ status: 'COMPLETED' }), { code: 409, events: ['begin', 'header', 'rollback'] });
});
test('insufficient stock rolls back before deduction', async () => {
  assert.deepEqual(await simulate({ available: 2 }), { code: 400, events: ['begin', 'header', 'lot', 'rollback'] });
});
test('lost stock update rolls back without creating a transaction', async () => {
  assert.deepEqual(await simulate({ affected: 0 }), { code: 409, events: ['begin', 'header', 'lot', 'deduct', 'rollback'] });
});
test('empty NPI cannot reach completion', async () => {
  assert.deepEqual(await simulate({ lines: [] }), { code: 409, events: ['begin', 'header', 'rollback'] });
});

test('a missing explicit lot never falls back to a different lot', async () => {
  const lines = [{ LineID: 1, STT: 1, MaterialID: 2, Quantity: 4, LotID: 'MISSING' }];
  assert.deepEqual(await simulate({ available: null, lines }), {
    code: 400, events: ['begin', 'header', 'lot', 'rollback'],
  });
});
