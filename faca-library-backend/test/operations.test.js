const test = require('node:test');
const assert = require('node:assert/strict');
const { canTransition, confirmedLines } = require('../src/services/pickingPolicy');
const { listPage, pendingScope } = require('../src/services/npiList');

const lines = [{ PickingLineID: 1, Quantity: 3 }, { PickingLineID: 2, Quantity: 5 }];
test('terminal states cannot be reopened and repeated events cannot post twice', () => {
  for (const status of ['PENDING', 'IN_PROGRESS', 'DELIVERED', 'COMPLETED', 'CANCELLED', 'REJECTED']) {
    assert.equal(canTransition(status, status), false);
    for (const end of ['COMPLETED', 'CANCELLED', 'REJECTED']) assert.equal(canTransition(end, status), false);
  }
  assert.equal(canTransition('PENDING', 'IN_PROGRESS'), true);
  assert.equal(canTransition('IN_PROGRESS', 'DELIVERED'), true);
  assert.equal(canTransition('DELIVERED', 'COMPLETED'), true);
  assert.equal(canTransition('DELIVERED', 'CANCELLED'), false);
});

test('partial quantities survive delivery, including zero and reordered lines', () => {
  const input = [{ id: 2, ConfirmedQty: 0 }, { id: 1, ConfirmedQty: 2 }];
  const picked = confirmedLines(lines, input, 'PENDING', 2);
  assert.deepEqual(picked.result.map(x => x.ConfirmedQty), [2, 0]);
  assert.deepEqual(confirmedLines(picked.result, [], 'IN_PROGRESS'), picked);
  assert.throws(() => confirmedLines(picked.result, [{ id: 2, ConfirmedQty: 1 }], 'IN_PROGRESS'));
});

test('bad quantities, duplicate and unknown line ids and inconsistent totals fail', () => {
  for (const qty of [-1, 4, Infinity, 'NaN', null]) {
    assert.throws(() => confirmedLines(lines, [{ id: 1, ConfirmedQty: qty }], 'PENDING'));
  }
  const row = { id: 1, ConfirmedQty: 2 };
  assert.throws(() => confirmedLines(lines, [row, row], 'PENDING'));
  assert.throws(() => confirmedLines(lines, [{ ...row, id: 3 }], 'PENDING'));
  assert.throws(() => confirmedLines(lines, [row], 'PENDING', 8));
  assert.throws(() => confirmedLines([], [], 'PENDING'));
});

test('dashboard filters assigned PM, warehouse and requester queues separately', () => {
  assert.match(pendingScope({}), /RequesterUserID/);
  assert.match(pendingScope({ pm: true }), /AssignedPmUserID/);
  assert.doesNotMatch(pendingScope({ warehouse: true }), /PENDING_PM/);
  assert.match(pendingScope({ admin: true }), /PENDING_PM.*OR.*PENDING_WAREHOUSE/);
});

test('paged search binds literal search values, limits rows and returns global SLA count', async () => {
  const params = {};
  const request = {
    input(name, type, value) { params[name] = value; },
    async query(statement) {
      assert.match(statement, /OFFSET @Offset/);
      assert.equal(statement.split('r.RequesterUserID = @UserId').length, 3);
      return { recordset: [], recordsets: [[], [{ totalItems: 360, overdueSla: 70 }]] };
    },
  };
  const result = await listPage(request, { NVarChar: String }, { keyword: 'A%_', page: 2, pageSize: 500 },
    ['r.RequesterUserID = @UserId'], x => x);
  assert.equal(params.Search, '%A\\%\\_%');
  assert.equal(params.Offset, 200);
  assert.equal(result.pagination.totalPages, 2);
  assert.equal(result.overdueSla, 70);
});

test('legacy callers still receive the unpaged list', async () => {
  const request = { async query(sql) {
    assert.doesNotMatch(sql, /OFFSET/);
    return { recordset: [1, 2] };
  } };
  assert.deepEqual(await listPage(request, {}, {}, ['1=1'], x => x), { success: true, data: [1, 2] });
});
