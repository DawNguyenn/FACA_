const { poolPromise, sql } = require('../config/db');
const { toSqlDateOrNull, toDecimalOrNull } = require('../services/labSyncService');
const { normalizeRowDatesForApi } = require('../utils/dataFormatters');
const { parsePagination, normalizeSortDir, buildPaginatedResponse } = require('../utils/pagination');

const ISSUE_SORT_MAP = {
    IssueId: 'v.IssueId',
    ReceivedDate: 'v.ReceivedDate',
    Received_Date: 'v.ReceivedDate',
    CreatedAt: 'v.CreatedAt',
    created_at: 'v.CreatedAt',
    Model: 'v.Model',
    BuildCode: 'v.BuildCode',
    Barcode: 'v.Barcode',
    VcmId: 'v.VcmId',
    Config: 'v.Config',
    AnalysisStatus: 'v.AnalysisStatus',
    FailureStatus: 'v.FailureStatus',
    DriFa: 'v.DriFa',
    DeliveryDate: 'v.DeliveryDate',
    ReturnDate: 'v.ReturnDate',
};

// 1. LẤY DANH SÁCH & TÌM KIẾM ISSUES (Core View dbo.vw_Web_Issues_Unified + Phân trang Server-side)
const getIssues = async (req, res) => {
    try {
        const {
            search,
            keyword,
            dataGroup,
            data_group,
            projectId,
            buildId,
            buildCode,
            category_id,
            config_name,
            process_stage,
            sample_type,
            barcode,
            model,
            status,
            analysis_status,
            dri_fa,
            sortBy,
            sortOrder,
            sortDir,
        } = req.query;

        const { page, pageSize, offset, isAll } = parsePagination(req.query, { defaultLimit: 50, maxLimit: 200 });
        const searchTerm = String(keyword ?? search ?? '').trim();
        const groupFilter = String(dataGroup ?? data_group ?? '').trim().toUpperCase();
        const statusFilter = String(status ?? analysis_status ?? '').trim();
        const sortExpr = ISSUE_SORT_MAP[String(sortBy || '').trim()] || 'v.ReceivedDate';
        const safeDir = normalizeSortDir(sortOrder ?? sortDir ?? 'desc', 'DESC');

        const pool = await poolPromise;
        const countReq = pool.request();
        const dataReq = pool.request();

        if (!isAll) {
            dataReq.input('Offset', sql.Int, offset);
            dataReq.input('PageSize', sql.Int, pageSize);
        }

        const baseConds = [];
        const viewConds = [];

        if (groupFilter === 'LAB' || groupFilter === 'LEFTOVER') {
            if (groupFilter === 'LEFTOVER') {
                baseConds.push("(LOWER(ISNULL(i.SourceKey, N'')) LIKE N'leftover%' OR UPPER(ISNULL(i.Process_Stage, N'')) = N'LEFTOVER' OR UPPER(ISNULL(ic.category_name, N'')) = N'LEFTOVER')");
            } else {
                baseConds.push("NOT (LOWER(ISNULL(i.SourceKey, N'')) LIKE N'leftover%' OR UPPER(ISNULL(i.Process_Stage, N'')) = N'LEFTOVER' OR UPPER(ISNULL(ic.category_name, N'')) = N'LEFTOVER')");
            }
            dataReq.input('DataGroup', sql.NVarChar(20), groupFilter);
            viewConds.push('v.DataGroup = @DataGroup');
        }

        if (projectId && !Number.isNaN(parseInt(projectId, 10))) {
            const pid = parseInt(projectId, 10);
            countReq.input('ProjectId', sql.Int, pid);
            dataReq.input('ProjectId', sql.Int, pid);
            baseConds.push('i.ProjectId = @ProjectId');
            viewConds.push('v.ProjectId = @ProjectId');
        }

        if (buildId && !Number.isNaN(parseInt(buildId, 10))) {
            const bid = parseInt(buildId, 10);
            countReq.input('BuildId', sql.Int, bid);
            dataReq.input('BuildId', sql.Int, bid);
            baseConds.push('i.BuildId = @BuildId');
            viewConds.push('v.BuildId = @BuildId');
        } else if (buildCode && String(buildCode).trim()) {
            const bc = String(buildCode).trim();
            countReq.input('BuildCode', sql.NVarChar(100), bc);
            dataReq.input('BuildCode', sql.NVarChar(100), bc);
            baseConds.push('COALESCE(b.BuildCode, i.BuildCode) = @BuildCode');
            viewConds.push('v.BuildCode = @BuildCode');
        }

        if (category_id && !Number.isNaN(parseInt(category_id, 10))) {
            const cid = parseInt(category_id, 10);
            countReq.input('CategoryId', sql.Int, cid);
            dataReq.input('CategoryId', sql.Int, cid);
            baseConds.push('i.category_id = @CategoryId');
            viewConds.push('v.CategoryId = @CategoryId');
        }

        if (config_name) {
            const likeVal = `%${String(config_name).trim()}%`;
            countReq.input('ConfigName', sql.NVarChar(150), likeVal);
            dataReq.input('ConfigName', sql.NVarChar(150), likeVal);
            baseConds.push('i.Config LIKE @ConfigName');
            viewConds.push('v.Config LIKE @ConfigName');
        }

        if (process_stage) {
            const val = String(process_stage).trim();
            countReq.input('ProcessStage', sql.NVarChar(100), val);
            dataReq.input('ProcessStage', sql.NVarChar(100), val);
            baseConds.push('i.Process_Stage = @ProcessStage');
            viewConds.push('v.ProcessStage = @ProcessStage');
        }

        if (sample_type) {
            const likeVal = `%${String(sample_type).trim()}%`;
            countReq.input('SampleType', sql.NVarChar(100), likeVal);
            dataReq.input('SampleType', sql.NVarChar(100), likeVal);
            baseConds.push('i.Sample_Type LIKE @SampleType');
            viewConds.push('v.SampleType LIKE @SampleType');
        }

        if (barcode) {
            const likeVal = `%${String(barcode).trim()}%`;
            countReq.input('Barcode', sql.NVarChar(100), likeVal);
            dataReq.input('Barcode', sql.NVarChar(100), likeVal);
            baseConds.push('i.Barcode LIKE @Barcode');
            viewConds.push('v.Barcode LIKE @Barcode');
        }

        if (model) {
            const likeVal = `%${String(model).trim()}%`;
            countReq.input('Model', sql.NVarChar(150), likeVal);
            dataReq.input('Model', sql.NVarChar(150), likeVal);
            baseConds.push('COALESCE(i.Model, p.ProjectCode) LIKE @Model');
            viewConds.push('v.Model LIKE @Model');
        }

        if (statusFilter) {
            countReq.input('StatusFilter', sql.NVarChar(50), statusFilter);
            dataReq.input('StatusFilter', sql.NVarChar(50), statusFilter);
            baseConds.push('(i.Analysis_Status = @StatusFilter OR i.Failure_Status = @StatusFilter OR i.status = @StatusFilter)');
            viewConds.push('(v.AnalysisStatus = @StatusFilter OR v.FailureStatus = @StatusFilter OR v.Status = @StatusFilter)');
        }

        if (dri_fa) {
            const likeVal = `%${String(dri_fa).trim()}%`;
            countReq.input('DriFa', sql.NVarChar(150), likeVal);
            dataReq.input('DriFa', sql.NVarChar(150), likeVal);
            baseConds.push('i.DRI_FA LIKE @DriFa');
            viewConds.push('v.DriFa LIKE @DriFa');
        }

        if (searchTerm) {
            const likeVal = `%${searchTerm}%`;
            countReq.input('Search', sql.NVarChar(255), likeVal);
            dataReq.input('Search', sql.NVarChar(255), likeVal);
            baseConds.push(`(
                COALESCE(i.Current_Symptom, i.symptom) LIKE @Search OR i.root_cause LIKE @Search OR i.solution LIKE @Search
                OR i.Barcode LIKE @Search OR COALESCE(i.Model, p.ProjectCode) LIKE @Search OR i.VCM_ID LIKE @Search
                OR COALESCE(i.Failure_Type, ic.category_name) LIKE @Search OR i.DRI_FA LIKE @Search OR i.note LIKE @Search
            )`);
            viewConds.push(`(
                v.Title LIKE @Search OR v.CurrentSymptom LIKE @Search OR v.RootCause LIKE @Search OR v.Solution LIKE @Search
                OR v.Barcode LIKE @Search OR v.Model LIKE @Search OR v.VcmId LIKE @Search
                OR v.FailureType LIKE @Search OR v.DriFa LIKE @Search OR v.Note LIKE @Search
            )`);
        }

        const baseWhereSql = baseConds.length > 0 ? ' AND ' + baseConds.join(' AND ') : '';
        const viewWhereSql = viewConds.length > 0 ? ' AND ' + viewConds.join(' AND ') : '';

        // 1. Dem truc tiep tren bang goc dbo.issues JOIN dbo.issue_categories
        const countSql = `
            SELECT COUNT(1) AS TotalCount
            FROM dbo.issues i
            LEFT JOIN dbo.issue_categories ic ON i.category_id = ic.category_id
            LEFT JOIN dbo.Projects p ON i.ProjectId = p.ProjectId
            LEFT JOIN dbo.Builds b ON i.BuildId = b.BuildId
            WHERE 1=1${baseWhereSql}
            OPTION (RECOMPILE);
        `;

        // 2. Truy van du lieu trang tu Core View dbo.vw_Web_Issues_Unified
        const pagingClause = isAll ? '' : 'OFFSET @Offset ROWS FETCH NEXT @PageSize ROWS ONLY';
        const dataSql = `
            SELECT
                v.*,
                v.IssueId         AS issue_id,
                v.Title           AS title,
                v.Config          AS config_name,
                v.ProcessStage    AS process_step,
                v.CurrentSymptom  AS symptom,
                v.RootCause       AS root_cause,
                v.Solution        AS solution,
                v.Status          AS status,
                v.CreatedAt       AS created_at,
                v.UpdatedAt       AS updated_at,
                v.SampleType      AS Sample_Type,
                v.VcmId           AS VCM_ID,
                v.ProcessStage    AS Process_Stage,
                v.FailureType     AS Failure_Type,
                v.ErrorNo         AS Error_No,
                v.ReceivedDate    AS Received_Date,
                v.AnalysisStatus  AS Analysis_Status,
                v.DriFa           AS DRI_FA,
                v.DeliveryDate    AS Delivery_Date,
                v.TimeHour        AS Time_Hour,
                v.CurrentSymptom  AS Current_Symptom,
                v.ReturnDate      AS Return_Date,
                v.DataGroup       AS category_name,
                v.CreatedByName   AS created_by_name,
                v.Department      AS department
            FROM dbo.vw_Web_Issues_Unified v
            WHERE 1=1${viewWhereSql}
            ORDER BY ${sortExpr} ${safeDir}, v.IssueId DESC
            ${pagingClause}
            OPTION (RECOMPILE);
        `;

        const [countResult, dataResult] = await Promise.all([
            countReq.query(countSql),
            dataReq.query(dataSql),
        ]);

        const totalItems = (countResult.recordset[0] && countResult.recordset[0].TotalCount) || 0;
        const rows = (dataResult.recordset || []).map(normalizeRowDatesForApi);

        res.status(200).json(
            buildPaginatedResponse(rows, { page, pageSize, totalItems, isAll }, { count: rows.length })
        );
    } catch (error) {
        console.error('Lỗi khi lấy danh sách Issues:', error);
        res.status(500).json({
            success: false,
            message: 'Lỗi hệ thống khi tải danh sách sự cố.',
            error: error.message
        });
    }
};

// 2. LẤY CHI TIẾT 1 ISSUE THEO ID
const getIssueById = async (req, res) => {
    try {
        const { id } = req.params;
        const pool = await poolPromise;

        const result = await pool.request()
            .input('id', sql.Int, id)
            .query(`
                SELECT 
                    i.*,
                    c.category_name,
                    u1.full_name AS created_by_name,
                    u2.full_name AS updated_by_name
                FROM dbo.issues i
                LEFT JOIN dbo.issue_categories c ON i.category_id = c.category_id
                LEFT JOIN dbo.users u1 ON i.created_by = u1.user_id
                LEFT JOIN dbo.users u2 ON i.updated_by = u2.user_id
                WHERE i.issue_id = @id
            `);

        if (result.recordset.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Không tìm thấy thông tin sự cố này.'
            });
        }

        res.status(200).json({
            success: true,
            data: result.recordset[0]
        });

    } catch (error) {
        console.error('Lỗi khi lấy chi tiết Issue:', error);
        res.status(500).json({
            success: false,
            message: 'Lỗi hệ thống khi tải chi tiết sự cố.',
            error: error.message
        });
    }
};

// 3. THÊM MỚI ISSUE (Chỉ dành cho Admin / Authorized Users)
const createIssue = async (req, res) => {
    try {
        const { title, category_id, config_name, process_step, symptom, root_cause, solution, created_by } = req.body;

        // Validate cơ bản các trường bắt buộc
        if (!title || !category_id || !config_name || !symptom || !root_cause || !solution || !created_by) {
            return res.status(400).json({
                success: false,
                message: 'Vui lòng điền đầy đủ các thông tin bắt buộc.'
            });
        }

        const pool = await poolPromise;

        const result = await pool.request()
            .input('title', sql.NVarChar(255), title)
            .input('category_id', sql.Int, category_id)
            .input('config_name', sql.VarChar(100), config_name)
            .input('process_step', sql.NVarChar(100), process_step || null)
            .input('symptom', sql.NVarChar(sql.MAX), symptom)
            .input('root_cause', sql.NVarChar(sql.MAX), root_cause)
            .input('solution', sql.NVarChar(sql.MAX), solution)
            .input('created_by', sql.Int, created_by)
            .query(`
                INSERT INTO dbo.issues (title, category_id, config_name, process_step, symptom, root_cause, solution, created_by)
                OUTPUT INSERTED.issue_id
                VALUES (@title, @category_id, @config_name, @process_step, @symptom, @root_cause, @solution, @created_by);
            `);

        const newIssueId = result.recordset[0].issue_id;

        res.status(201).json({
            success: true,
            message: 'Thêm mới thông tin sự cố thành công!',
            issue_id: newIssueId
        });

    } catch (error) {
        console.error('Lỗi khi thêm mới Issue:', error);
        res.status(500).json({
            success: false,
            message: 'Lỗi hệ thống khi thêm sự cố.',
            error: error.message
        });
    }
};

// 4. CẬP NHẬT ISSUE (hỗ trợ sửa inline các cột Lab-View trên /lab-view)
const updateIssue = async (req, res) => {
    try {
        const { id } = req.params;
        const body = req.body || {};

        const pool = await poolPromise;
        const request = pool.request().input('id', sql.Int, id);
        const setClauses = ['updated_at = GETDATE()'];

        const addField = (col, type, val) => {
            request.input(col, type, val);
            setClauses.push(`${col} = @${col}`);
        };

        if (body.title !== undefined) addField('title', sql.NVarChar(255), body.title);
        if (body.category_id !== undefined) addField('category_id', sql.Int, body.category_id);
        if (body.config_name !== undefined) addField('config_name', sql.VarChar(100), body.config_name);
        if (body.process_step !== undefined) addField('process_step', sql.NVarChar(100), body.process_step);
        if (body.symptom !== undefined) addField('symptom', sql.NVarChar(sql.MAX), body.symptom);
        if (body.root_cause !== undefined) addField('root_cause', sql.NVarChar(sql.MAX), body.root_cause);
        if (body.solution !== undefined) addField('solution', sql.NVarChar(sql.MAX), body.solution);
        if (body.status !== undefined) addField('status', sql.VarChar(20), body.status || 'OPEN');
        if (body.updated_by !== undefined || req.user?.userId) {
            addField('updated_by', sql.Int, body.updated_by ?? req.user?.userId ?? null);
        }

        // 17 cột Lab-View (cho phép sửa inline từng ô trên /lab-view)
        if (body.Sample_Type !== undefined) addField('Sample_Type', sql.NVarChar(100), body.Sample_Type || null);
        if (body.Model !== undefined) addField('Model', sql.NVarChar(150), body.Model || null);
        if (body.Barcode !== undefined) addField('Barcode', sql.NVarChar(100), body.Barcode || null);
        if (body.VCM_ID !== undefined) addField('VCM_ID', sql.NVarChar(100), body.VCM_ID || null);
        if (body.Config !== undefined) {
            addField('Config', sql.NVarChar(200), body.Config || null);
            if (body.config_name === undefined) {
                request.input('config_name_sync', sql.VarChar(100), body.Config ? String(body.Config).slice(0, 100) : null);
                setClauses.push('config_name = @config_name_sync');
            }
        }
        if (body.Process_Stage !== undefined) {
            addField('Process_Stage', sql.NVarChar(100), body.Process_Stage || null);
            if (body.process_step === undefined) {
                request.input('process_step_sync', sql.NVarChar(100), body.Process_Stage || null);
                setClauses.push('process_step = @process_step_sync');
            }
        }
        if (body.Failure_Type !== undefined) addField('Failure_Type', sql.NVarChar(100), body.Failure_Type || null);
        if (body.Error_No !== undefined) addField('Error_No', sql.NVarChar(100), body.Error_No || null);
        if (body.Received_Date !== undefined) addField('Received_Date', sql.Date, toSqlDateOrNull(body.Received_Date));
        if (body.Receiver !== undefined) addField('Receiver', sql.NVarChar(150), body.Receiver || null);
        if (body.Analysis_Status !== undefined) addField('Analysis_Status', sql.NVarChar(50), body.Analysis_Status || null);
        if (body.DRI_FA !== undefined) addField('DRI_FA', sql.NVarChar(150), body.DRI_FA || null);
        if (body.Delivery_Date !== undefined) addField('Delivery_Date', sql.Date, toSqlDateOrNull(body.Delivery_Date));
        if (body.Time_Hour !== undefined) addField('Time_Hour', sql.Decimal(10, 2), toDecimalOrNull(body.Time_Hour));
        if (body.Current_Symptom !== undefined) addField('Current_Symptom', sql.NVarChar(sql.MAX), body.Current_Symptom || null);
        if (body.Return_Date !== undefined) addField('Return_Date', sql.Date, toSqlDateOrNull(body.Return_Date));
        if (body.Note !== undefined) addField('Note', sql.NVarChar(sql.MAX), body.Note || null);

        const result = await request.query(`
            UPDATE dbo.issues
            SET ${setClauses.join(', ')}
            WHERE issue_id = @id;
        `);

        if (result.rowsAffected[0] === 0) {
            return res.status(404).json({
                success: false,
                message: 'Không tìm thấy sự cố để cập nhật.'
            });
        }

        res.status(200).json({
            success: true,
            message: 'Cập nhật sự cố thành công!'
        });

    } catch (error) {
        console.error('Lỗi khi cập nhật Issue:', error);
        res.status(500).json({
            success: false,
            message: 'Lỗi hệ thống khi cập nhật sự cố.',
            error: error.message
        });
    }
};

// 5. XÓA ISSUE
const deleteIssue = async (req, res) => {
    try {
        const { id } = req.params;
        const pool = await poolPromise;

        const result = await pool.request()
            .input('id', sql.Int, id)
            .query(`DELETE FROM dbo.issues WHERE issue_id = @id;`);

        if (result.rowsAffected[0] === 0) {
            return res.status(404).json({
                success: false,
                message: 'Không tìm thấy sự cố để xóa.'
            });
        }

        res.status(200).json({
            success: true,
            message: 'Xóa sự cố thành công!'
        });

    } catch (error) {
        console.error('Lỗi khi xóa Issue:', error);
        res.status(500).json({
            success: false,
            message: 'Lỗi hệ thống khi xóa sự cố.',
            error: error.message
        });
    }
};

module.exports = {
    getIssues,
    getIssueById,
    createIssue,
    updateIssue,
    deleteIssue
};