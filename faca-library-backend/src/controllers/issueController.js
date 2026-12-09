const { poolPromise, sql } = require('../config/db');
const { toSqlDateOrNull, toDecimalOrNull } = require('../services/labSyncService');

// 1. LẤY DANH SÁCH & TÌM KIẾM ISSUES (Dành cho cả Staff, Admin và /lab-view)
const getIssues = async (req, res) => {
    try {
        const {
            search,
            category_id,
            config_name,
            process_stage,
            sample_type,
            barcode,
            model,
            analysis_status,
            dri_fa,
        } = req.query;
        const pool = await poolPromise;
        
        let query = `
            SELECT
                v.IssueId         AS issue_id,
                v.DataGroup,
                v.SourceKey,
                v.Title           AS title,
                v.Config          AS config_name,
                v.ProcessStage    AS process_step,
                v.CurrentSymptom  AS symptom,
                v.RootCause       AS root_cause,
                v.Solution        AS solution,
                v.Status          AS status,
                v.FailureStatus,
                v.CreatedAt       AS created_at,
                v.UpdatedAt       AS updated_at,
                v.SampleType      AS Sample_Type,
                v.Model,
                v.Barcode,
                v.VcmId           AS VCM_ID,
                v.Config,
                v.ProcessStage    AS Process_Stage,
                v.FailureType     AS Failure_Type,
                v.ErrorNo         AS Error_No,
                v.ReceivedDate    AS Received_Date,
                v.Receiver,
                v.AnalysisStatus  AS Analysis_Status,
                v.DriFa           AS DRI_FA,
                v.DeliveryDate    AS Delivery_Date,
                v.TimeHour        AS Time_Hour,
                v.CurrentSymptom  AS Current_Symptom,
                v.ReturnDate      AS Return_Date,
                v.Note,
                v.DataGroup       AS category_name,
                v.CreatedByName   AS created_by_name,
                v.Department      AS department
            FROM dbo.vw_Web_LabAndLeftOver v
            WHERE 1=1
        `;

        const request = pool.request();

        // Lọc theo từ khóa tìm kiếm
        if (search) {
            query += ` AND (
                v.Title LIKE @search OR v.CurrentSymptom LIKE @search OR v.RootCause LIKE @search OR v.Solution LIKE @search
                OR v.Barcode LIKE @search OR v.Model LIKE @search OR v.VcmId LIKE @search
                OR v.FailureType LIKE @search OR v.DriFa LIKE @search OR v.Note LIKE @search
            )`;
            request.input('search', sql.NVarChar, `%${search}%`);
        }

        // Lọc theo Loại lỗi / nhóm dữ liệu
        if (category_id) {
            query += ` AND v.CategoryId = @category_id`;
            request.input('category_id', sql.Int, category_id);
        }

        // Lọc theo Mã Config Camera
        if (config_name) {
            query += ` AND v.Config LIKE @config_name`;
            request.input('config_name', sql.NVarChar, `%${config_name}%`);
        }

        if (process_stage) {
            query += ` AND v.ProcessStage = @process_stage`;
            request.input('process_stage', sql.NVarChar(100), process_stage);
        }

        if (sample_type) {
            query += ` AND v.SampleType LIKE @sample_type`;
            request.input('sample_type', sql.NVarChar(100), `%${sample_type}%`);
        }

        if (barcode) {
            query += ` AND v.Barcode LIKE @barcode`;
            request.input('barcode', sql.NVarChar(100), `%${barcode}%`);
        }

        if (model) {
            query += ` AND v.Model LIKE @model`;
            request.input('model', sql.NVarChar(150), `%${model}%`);
        }

        if (analysis_status) {
            query += ` AND v.AnalysisStatus = @analysis_status`;
            request.input('analysis_status', sql.NVarChar(50), analysis_status);
        }

        if (dri_fa) {
            query += ` AND v.DriFa LIKE @dri_fa`;
            request.input('dri_fa', sql.NVarChar(150), `%${dri_fa}%`);
        }

        query += ` ORDER BY v.CreatedAt DESC, v.IssueId DESC`;

        const result = await request.query(query);

        res.status(200).json({
            success: true,
            count: result.recordset.length,
            data: result.recordset
        });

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