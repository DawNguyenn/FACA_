/**
 * mailer.js — Gửi email qua Gmail SMTP dùng Nodemailer.
 *
 * Chỉ dùng cho luồng "Quên mật khẩu": gửi mã OTP 6 số đến hộp thư Gmail
 * của người dùng. TUYỆT ĐỐI không log mã OTP ra ngoài (chỉ log kết quả gửi).
 *
 * Cấu hình qua biến môi trường (.env), ưu tiên tên mới rồi đến tên cũ:
 *   SMTP_HOST  (mặc định smtp.gmail.com)
 *   SMTP_PORT  (mặc định 587 — STARTTLS)
 *   SMTP_SECURE (true nếu cổng 465 implicit SSL; mặc định false)
 *   SMTP_USER / EMAIL_USER  (địa chỉ Gmail gửi đi)
 *   SMTP_PASS / EMAIL_PASS  (App Password 16 ký tự của Gmail)
 *   SMTP_FROM               (định dạng "Tên <email>")
 */

const nodemailer = require('nodemailer');
// Nạp .env ngay tại đây để mailer dùng được ở mọi entry point.
require('dotenv').config({ quiet: true });

// Bỏ qua giá trị mẫu/placeholder trong .env
const isPlaceholder = (value) => !value || /your_|placeholder|example\.com/i.test(value);
const firstReal = (...values) => values.find((v) => !isPlaceholder(v)) || undefined;

const SMTP_HOST = process.env.SMTP_HOST || 'smtp.gmail.com';
const SMTP_PORT = parseInt(process.env.SMTP_PORT || '587', 10);
const SMTP_USER = firstReal(process.env.SMTP_USER, process.env.EMAIL_USER);
const SMTP_PASS = firstReal(process.env.SMTP_PASS, process.env.EMAIL_PASS);
// secure: true chỉ khi cổng 465 (implicit SSL); 587/2525 dùng STARTTLS (secure=false)
const SMTP_SECURE = process.env.SMTP_SECURE != null
    ? /^(1|true|yes|on)$/i.test(String(process.env.SMTP_SECURE).trim())
    : SMTP_PORT === 465;
const SMTP_FROM = firstReal(process.env.SMTP_FROM)
    || (SMTP_USER ? `"FACA Library Support" <${SMTP_USER}>` : undefined);

// Timeout chống treo khi firewall nội bộ "nuốt" gói tin im lặng
const SMTP_TIMEOUTS = {
    connectionTimeout: parseInt(process.env.SMTP_CONNECTION_TIMEOUT || '10000', 10),
    greetingTimeout: parseInt(process.env.SMTP_GREETING_TIMEOUT || '10000', 10),
    socketTimeout: parseInt(process.env.SMTP_SOCKET_TIMEOUT || '15000', 10),
};

// Tạo transporter dùng chung (tạo lazy 1 lần). Thiếu cấu hình → ném lỗi rõ.
let transporter = null;
const getTransporter = () => {
    if (!SMTP_USER || !SMTP_PASS) {
        throw new Error('Chưa cấu hình SMTP_USER/SMTP_PASS (App Password Gmail) trong .env.');
    }
    if (!transporter) {
        transporter = nodemailer.createTransport({
            host: SMTP_HOST,
            port: SMTP_PORT,
            secure: SMTP_SECURE, // true = 465, false = 587 STARTTLS
            auth: { user: SMTP_USER, pass: SMTP_PASS },
            connectionTimeout: SMTP_TIMEOUTS.connectionTimeout,
            greetingTimeout: SMTP_TIMEOUTS.greetingTimeout,
            socketTimeout: SMTP_TIMEOUTS.socketTimeout,
        });
    }
    return transporter;
};

const describeError = (error) => ({
    message: error && error.message,
    code: error && error.code,
    responseCode: error && error.responseCode,
    command: error && error.command,
});

/**
 * Gửi email chứa mã OTP đặt lại mật khẩu.
 * @param {string} toEmail  Địa chỉ Gmail người nhận
 * @param {string} otpCode  Mã OTP 6 số (chỉ để đưa vào nội dung email)
 * @param {number} ttlMinutes Thời gian hiệu lực (phút) để hiển thị trong email
 * @returns {Promise<{success: boolean, message?: string, messageId?: string}>}
 */
const sendOtpEmail = async (toEmail, otpCode, ttlMinutes = 3) => {
    const html = `
    <div style="font-family: Arial, Helvetica, sans-serif; max-width: 560px; margin: 0 auto; border: 1px solid #e0e0e0; border-radius: 10px; overflow: hidden;">
        <div style="background: #c00000; color: #ffffff; padding: 20px 28px;">
            <h2 style="margin: 0; font-size: 20px;">FACA Library — Đặt lại mật khẩu</h2>
        </div>
        <div style="padding: 28px;">
            <p>Xin chào,</p>
            <p>Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản của bạn. Mã xác thực (OTP) của bạn là:</p>
            <p style="text-align: center; margin: 24px 0;">
                <span style="display: inline-block; font-family: Consolas, Menlo, monospace; font-size: 34px; font-weight: 700; letter-spacing: 10px; color: #c00000;">${otpCode}</span>
            </p>
            <p style="font-size: 13px; color: #555;">Mã này có hiệu lực trong <strong>${ttlMinutes} phút</strong>. Vui lòng <strong>không chia sẻ</strong> mã này cho bất kỳ ai.</p>
            <hr style="border: none; border-top: 1px solid #eee; margin: 24px 0;">
            <p style="font-size: 12px; color: #999;">Nếu bạn không yêu cầu đặt lại mật khẩu, vui lòng bỏ qua email này — mật khẩu hiện tại của bạn vẫn không thay đổi.</p>
        </div>
    </div>`;

    const mailOptions = {
        from: SMTP_FROM,
        to: toEmail,
        subject: 'Mã xác thực khôi phục mật khẩu (OTP) — FACA Library',
        html,
    };

    try {
        // KHÔNG BAO GIỜ log mailOptions (chứa OTP) — chỉ log kết quả gửi.
        const info = await getTransporter().sendMail(mailOptions);
        console.log(`📧 [Mailer] Đã gửi OTP tới ${toEmail} | messageId: ${info.messageId}`);
        return { success: true, messageId: info.messageId };
    } catch (error) {
        console.error('Lỗi gửi email OTP (sendOtpEmail):', describeError(error));
        if (error && error.stack) console.error(error.stack);
        return { success: false, message: (error && error.message) || 'Gửi email thất bại.' };
    }
};

/** Kiểm tra kết nối SMTP lúc khởi động (tùy chọn, không chặn server). */
const verifyConnection = async () => {
    try {
        if (!SMTP_USER || !SMTP_PASS) {
            console.warn('⚠️  [Mailer] Chưa cấu hình SMTP_USER/SMTP_PASS — bỏ qua kiểm tra SMTP.');
            return false;
        }
        await getTransporter().verify();
        console.log('✅ [Mailer] Kết nối SMTP (Gmail) thành công.');
        return true;
    } catch (error) {
        console.warn('⚠️  [Mailer] Kiểm tra SMTP thất bại:', describeError(error));
        return false;
    }
};

module.exports = sendOtpEmail;
module.exports.sendOtpEmail = sendOtpEmail;
module.exports.verifyConnection = verifyConnection;
module.exports.config = {
    host: SMTP_HOST,
    port: SMTP_PORT,
    secure: SMTP_SECURE,
    user: SMTP_USER,
    from: SMTP_FROM,
    configured: Boolean(SMTP_USER && SMTP_PASS),
};

