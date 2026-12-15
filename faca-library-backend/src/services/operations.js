const { sql } = require('../config/db');

const closed = `(Return_Date IS NOT NULL OR UPPER(COALESCE(Analysis_Status,'')) IN ('DONE','COMPLETED','CLOSED','RESOLVED')
  OR UPPER(ISNULL(status,'')) IN ('CLOSED','RESOLVED'))`;

async function analytics(pool, days, group, query = {}) {
  const dimensions = { defects: 'defect', models: 'modelName', owners: 'ownerName', trend: 'CONVERT(char(10),received,23)' };
  const dimension = Object.hasOwn(dimensions,query.dimension) ? dimensions[query.dimension] : null;
  const offset = (Math.max(1, Math.min(100000, parseInt(query.page,10) || 1)) - 1) * 30;
  const result = await pool.request().input('Days', sql.Int, days).input('Group', sql.VarChar(10), group)
    .input('Label',sql.NVarChar(sql.MAX), String(query.label || ''))
    .input('Offset',sql.Int,offset).query(`
    SET NOCOUNT ON;
    DECLARE @today date = CAST(GETDATE() AS date);
    SELECT issue_id,Barcode,VCM_ID,CAST(Received_Date AS date) AS received, COALESCE(NULLIF(TRIM(Model),''),N'Chưa có model') AS modelName,
      COALESCE(NULLIF(TRIM(Failure_Type),''),NULLIF(TRIM(Current_Symptom),''),N'Chưa phân loại') AS defect,
      COALESCE(NULLIF(TRIM(DRI_FA),''),N'Chưa phân công') AS ownerName,
      CASE WHEN ${closed} THEN 1 ELSE 0 END AS done,
      CASE WHEN Return_Date >= Received_Date THEN DATEDIFF(day,Received_Date,Return_Date) END AS duration
    INTO #samples FROM dbo.issues
    WHERE Received_Date >= DATEADD(day,1-@Days,@today) AND Received_Date < DATEADD(day,1,@today)
      AND (@Group='all' OR (@Group='leftover' AND SourceKey LIKE 'leftover%')
        OR (@Group='lab' AND ISNULL(SourceKey,'') NOT LIKE 'leftover%'));
    ${dimension ? `
    SELECT issue_id,Barcode,VCM_ID,received,modelName,ownerName,defect,done
    FROM #samples WHERE ${dimension}=@Label ORDER BY received DESC, issue_id DESC
    OFFSET @Offset ROWS FETCH NEXT 30 ROWS ONLY;` : `
    SELECT COUNT(*) AS total, ISNULL(SUM(done),0) AS completed, AVG(CAST(duration AS float)) AS avgDays FROM #samples;
    SELECT CONVERT(char(10),received,23) AS label, COUNT(*) AS amount,SUM(done) AS completed FROM #samples GROUP BY received ORDER BY received;
    SELECT TOP 10 defect AS label, COUNT(*) AS amount FROM #samples GROUP BY defect ORDER BY amount DESC, defect;
    SELECT TOP 10 modelName AS label, COUNT(*) AS amount FROM #samples GROUP BY modelName ORDER BY amount DESC, modelName;
    SELECT TOP 10 ownerName AS label, COUNT(*) AS amount,SUM(done) AS completed FROM #samples GROUP BY ownerName ORDER BY amount DESC, ownerName;
    ` }
    DROP TABLE #samples;
  `);
  if (dimension) return result.recordset;
  const [summary, trend, defects, models, owners] = result.recordsets;
  return { ...summary[0], trend, defects, models, owners };
}

async function workspace(pool, userId) {
  const result = await pool.request().input('Uid', sql.Int, userId).query(`
    DECLARE @role int, @name nvarchar(255), @code nvarchar(100);
    SELECT @role=role_id,@name=NULLIF(TRIM(full_name),''),@code=NULLIF(TRIM(employee_code),'')
      FROM dbo.users WHERE user_id=@Uid AND is_active=1;
    IF @role IS NULL RETURN;
    SELECT RequestID AS id, DocNo AS title, Status AS stage, RequesterName AS detail, CreatedAt AS created,
      DATEDIFF(minute,GETDATE(),DATEADD(hour,48,CreatedAt)) AS minutesLeft,
      CASE WHEN Status='PENDING_PM' AND (@role=1 OR (@role=2 AND (AssignedPmUserID=@Uid OR AssignedPmUserID IS NULL))) THEN 'pm'
           WHEN Status='PENDING_WAREHOUSE' AND @role IN (1,3) THEN 'warehouse' ELSE 'mine' END AS queue
    FROM dbo.NPI_MaterialRequests
    WHERE Status IN ('PENDING_PM','PENDING_WAREHOUSE') AND (RequesterUserID=@Uid OR @role=1 OR
      (@role=2 AND Status='PENDING_PM' AND (AssignedPmUserID=@Uid OR AssignedPmUserID IS NULL))
      OR (@role=3 AND Status='PENDING_WAREHOUSE')) ORDER BY CreatedAt;
    SELECT PickingRequestID AS id,RefNo AS title,Status AS stage,RequesterName AS detail,RequiredDate AS due,
      DATEDIFF(minute,GETDATE(),DATEADD(day,1,CAST(RequiredDate AS datetime))) AS minutesLeft,
      CASE WHEN @role IN (1,3) THEN 'picking' ELSE 'requested' END AS queue
    FROM dbo.PickingRequests WHERE Status IN ('PENDING','IN_PROGRESS') AND (@role IN (1,3) OR CreatedBy=@Uid)
    ORDER BY RequiredDate;
    SELECT issue_id AS id, COALESCE(NULLIF(Barcode,''),NULLIF(VCM_ID,'')) AS code, Model AS title,
      Analysis_Status AS stage, COALESCE(Current_Symptom,Failure_Type) AS detail, Received_Date AS created,
      'fa' AS queue FROM dbo.issues
    WHERE (TRIM(DRI_FA)=@code OR (TRIM(DRI_FA)=@name AND NOT EXISTS
      (SELECT 1 FROM dbo.users WHERE user_id<>@Uid AND TRIM(full_name)=@name AND is_active=1)))
      AND NOT ${closed} ORDER BY Received_Date;
  `);
  return result.recordsets.flat();
}

async function sampleHistory(pool, code, userId) {
  const result = await pool.request().input('Uid',sql.Int,userId).input('Code',sql.NVarChar(160),code).query(`
    SELECT issue_id AS id, Model, Config, BuildCode, Sample_Type, Barcode, VCM_ID, Process_Stage,
      Analysis_Status, Receiver, DRI_FA, Received_Date, Delivery_Date, Return_Date, Failure_Type,
      Current_Symptom, symptom, root_cause, solution, SourceKey, updated_at
    FROM dbo.issues WHERE Barcode=@Code OR VCM_ID=@Code
    ORDER BY Received_Date DESC,issue_id DESC;
    SELECT p.PickingRequestID AS id,p.RefNo,p.RequesterName,p.Status,p.CreatedAt,p.ConfirmedAt,p.DeliveredAt,p.ReceivedAt
    FROM dbo.PickingRequests p WHERE (p.CreatedBy=@Uid OR EXISTS(
      SELECT 1 FROM dbo.users WHERE user_id=@Uid AND role_id IN (1,2,3) AND is_active=1))
      AND (p.RefNo=@Code OR EXISTS (SELECT 1 FROM dbo.PickingRequestLines l
          WHERE l.PickingRequestID=p.PickingRequestID AND (l.Barcode=@Code OR l.VCM_ID=@Code)))
    ORDER BY p.CreatedAt DESC;
  `);
  return { records:result.recordsets[0], requests:result.recordsets[1] };
}

module.exports = { analytics, workspace, sampleHistory };
