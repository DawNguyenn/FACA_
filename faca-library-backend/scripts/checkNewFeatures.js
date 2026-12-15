// Integration checks use SELECTs on application data and writes only to session-local temporary tables.
const assert = require('node:assert/strict');
const { poolPromise, sql } = require('../src/config/db');
const { review } = require('../src/services/lotWorkbook');
const { analytics, workspace, sampleHistory } = require('../src/services/operations');

class SandboxRequest extends sql.Request {
  async query(statement) {
    const isolated = statement.replaceAll('dbo.InventoryLots','#lots').replaceAll('dbo.InventoryTransactions','#journal');
    assert.doesNotMatch(isolated,/\b(?:INSERT|UPDATE|DELETE|MERGE|INTO)\s+(?:INTO\s+)?dbo\./i);
    const result = await super.query(`
      SELECT TOP 0 LotRecordId, Lot_ID, ProjectId, BuildId, MaterialID, VendorId, Config, StockQty, ShipmentQty, ReceivedDate,
        Location,ItemCategory,SourceKey,SourceTable,SourceStagingID,ImportBatchId INTO #lots FROM dbo.InventoryLots;
      SELECT TOP 0 TransactionType,ReferenceNo,Quantity,ConfirmedQty,LotRecordId,ProjectId,BuildID,MaterialID,
        CreatedBy,TransactionDate,ImportBatchId,SourceTable,SourceStagingID INTO #journal FROM dbo.InventoryTransactions;
      ${isolated}
      SELECT (SELECT COUNT(*) FROM #lots) AS lots,(SELECT COUNT(*) FROM #journal) AS journal;
    `);
    this.counts = result.recordsets.at(-1)[0];
    SandboxRequest.counts = this.counts;
    return result;
  }
}

async function run() {
  const pool = await poolPromise;
  try {
    const { recordset: [row] } = await pool.request().query(`
      SELECT TOP 1 ProjectCode,(SELECT TOP 1 MaterialID FROM dbo.Materials WHERE MaterialName IS NOT NULL) AS MaterialID,
        (SELECT TOP 1 user_id FROM dbo.users WHERE is_active=1) AS uid,
        (SELECT TOP 1 Barcode FROM dbo.issues WHERE LEN(Barcode) BETWEEN 1 AND 160) AS barcode
      FROM dbo.Projects WHERE LEN(ProjectCode)>0 GROUP BY ProjectCode HAVING COUNT(*)=1`);
    const draft = { ...row, line:2, LotID:'FACTS-ONLY-IN-TEMP', Quantity:5, ReceivedDate:'2026-02-01' };
    const isolated = { ...sql, Request:SandboxRequest };
    const success = await review(pool,isolated,[draft],row.uid,true);
    assert.ok(success.batch,success.rows[0].problem);
    assert.deepEqual(SandboxRequest.counts,{ lots:1, journal:1 });
    for (const invalid of [{ LotID:draft.LotID },{ Quantity:'3.5' },{ ReceivedDate:'2026-02-30' },{ MaterialID:'not-an-id' }]) {
      const other = { ...draft, line:3, LotID:'OTHER', ...invalid };
      const failed = await review(pool,isolated,[draft,other],row.uid,true);
      assert.ok(failed.errors > 0 && !failed.batch);
      assert.deepEqual(SandboxRequest.counts,{ lots:0, journal:0 });
    }
    console.log('PASS Excel commit, duplicate, quantity, date, material (temporary tables only)');
    const data = await analytics(pool,365,'all');
    assert.equal(data.total,data.trend.reduce((sum,r)=>sum+r.amount,0));
    for (const dimension of ['trend','defects','owners','models']) {
      const point = data[dimension][0];
      if (point) assert.equal((await analytics(pool,365,'all',{dimension,label:point.label})).length,Math.min(30,point.amount));
    }
    assert.ok(Array.isArray(await workspace(pool,row.uid)));
    if (row.barcode) assert.ok((await sampleHistory(pool,row.barcode,row.uid)).records.length);
    console.log('PASS analytics, detail lists, workspace and sample records');
  } finally { await pool.close(); }
}
run().catch(err => { console.error(err.message); process.exitCode=1; });
