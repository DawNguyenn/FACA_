/**
 * Đảm bảo bảng dbo.users có đủ các cột phục vụ Trang cá nhân:
 * - cover_url NVARCHAR(500) NULL (ảnh bìa / preset theme)
 * - last_login_at DATETIME2 NULL (thời điểm đăng nhập gần nhất)
 * - Backfill created_at nếu bản ghi cũ đang bị NULL
 * Chạy idempotent 1 lần duy nhất mỗi chu kỳ server.
 */
let ensurePromise = null;

async function ensureUserProfileColumns(pool) {
    if (!ensurePromise) {
        ensurePromise = (async () => {
            await pool.request().query(`
                IF COL_LENGTH('dbo.users', 'cover_url') IS NULL
                    ALTER TABLE dbo.users ADD cover_url NVARCHAR(500) NULL;
                IF COL_LENGTH('dbo.users', 'last_login_at') IS NULL
                    ALTER TABLE dbo.users ADD last_login_at DATETIME2 NULL;
                UPDATE dbo.users SET created_at = GETDATE() WHERE created_at IS NULL;
            `);
        })().catch((err) => {
            ensurePromise = null;
            throw err;
        });
    }
    return ensurePromise;
}

module.exports = { ensureUserProfileColumns };
