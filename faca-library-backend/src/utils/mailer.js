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

const fs = require('fs');
const path = require('path');
const nodemailer = require('nodemailer');
// Nạp .env ngay tại đây để mailer dùng được ở mọi entry point.
require('dotenv').config({ quiet: true });

const ASSETS_DIR = path.resolve(__dirname, '..', 'assets', 'images');
const SIGNATURE_LOGO_PATH = path.join(ASSETS_DIR, 'LG_Innotek_logo.png');
const HEADER_ICON_PATH = path.join(ASSETS_DIR, 'lg.png');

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
    const attachments = [];
    const hasHeaderIcon = fs.existsSync(HEADER_ICON_PATH);
    const hasSignatureLogo = fs.existsSync(SIGNATURE_LOGO_PATH);

    if (hasHeaderIcon) {
        attachments.push({
            filename: 'lg.png',
            path: HEADER_ICON_PATH,
            contentType: 'image/png',
            cid: 'lg-icon',
            contentDisposition: 'inline',
        });
    }

    if (hasSignatureLogo) {
        attachments.push({
            filename: 'LG_Innotek_logo.png',
            path: SIGNATURE_LOGO_PATH,
            contentType: 'image/png',
            cid: 'lg-innotek-logo',
            contentDisposition: 'inline',
        });
    }

    const headerIconCell = hasHeaderIcon
        ? `<td width="64" valign="middle" style="padding-right: 14px;">
               <img src="cid:lg-icon" alt="LG" width="50" height="50" style="width: 50px; height: 50px; object-fit: contain; display: block; border: 0; outline: none; text-decoration: none; background: transparent;" />
           </td>`
        : '';

    const signatureLogoRow = hasSignatureLogo
        ? `<td valign="middle" style="padding-right: 16px;">
               <img src="cid:lg-innotek-logo" alt="LG Innotek" style="height: 32px; width: auto; display: block; border: 0; outline: none; text-decoration: none; background: transparent; box-shadow: none;" />
           </td>`
        : '';

    const html = `<!DOCTYPE html>
<html lang="vi">
<head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="color-scheme" content="light" />
    <meta name="supported-color-schemes" content="light" />
    <title>Mã xác thực khôi phục mật khẩu (OTP) — FACA Library</title>
</head>
<body style="margin: 0; padding: 0; background-color: #F3F4F6; font-family: Arial, Helvetica, sans-serif; color: #1F2937; -webkit-font-smoothing: antialiased;">
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background-color: #F3F4F6; padding: 28px 12px;">
        <tr>
            <td align="center">
                <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width: 520px; background-color: #FFFFFF; border: 1px solid #E5E7EB; border-radius: 12px; overflow: hidden; border-collapse: separate;">
                    <!-- Header -->
                    <tr>
                        <td style="background-color: #C8102E; padding: 20px 24px;">
                            <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
                                <tr>
                                    ${headerIconCell}
                                    <td valign="middle">
                                        <div style="font-size: 11px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #FDECEC; margin-bottom: 2px;">
                                            FACTS · LG Innotek Vietnam
                                        </div>
                                        <div style="font-size: 18px; font-weight: 700; color: #FFFFFF; line-height: 1.3;">
                                            FACA Library — Khôi phục mật khẩu
                                        </div>
                                    </td>
                                </tr>
                            </table>
                        </td>
                    </tr>

                    <!-- Body -->
                    <tr>
                        <td style="padding: 28px 24px 20px 24px; background-color: #FFFFFF;">
                            <p style="margin: 0 0 12px 0; font-size: 15px; line-height: 1.6; color: #111827;">
                                Xin chào,
                            </p>
                            <p style="margin: 0 0 22px 0; font-size: 14px; line-height: 1.65; color: #374151;">
                                Chúng tôi đã nhận được yêu cầu đặt lại mật khẩu cho tài khoản <strong>FACA Library</strong> của bạn. Vui lòng sử dụng mã xác thực (OTP) dưới đây để tiếp tục:
                            </p>

                            <!-- OTP Box -->
                            <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin: 0 0 22px 0;">
                                <tr>
                                    <td align="center" style="background-color: #FFF5F6; border: 1.5px dashed #F5C2C7; border-radius: 8px; padding: 20px 16px;">
                                        <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.1em; color: #9F1239; margin-bottom: 8px;">
                                            Mã xác thực OTP
                                        </div>
                                        <div style="font-family: Consolas, 'Courier New', Menlo, monospace; font-size: 32px; font-weight: 700; letter-spacing: 8px; color: #C8102E; line-height: 1.2; padding-left: 8px;">
                                            ${otpCode}
                                        </div>
                                    </td>
                                </tr>
                            </table>

                            <!-- Security Warning -->
                            <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin: 0 0 22px 0;">
                                <tr>
                                    <td style="background-color: #FEFCE8; border: 1px solid #FDE68A; border-radius: 8px; padding: 12px 14px; font-size: 13px; line-height: 1.55; color: #854D0E;">
                                        <strong>Lưu ý bảo mật:</strong> Mã OTP này chỉ có hiệu lực trong vòng <strong>${ttlMinutes} phút</strong>. Tuyệt đối <strong>không chia sẻ</strong> mã xác thực này cho bất kỳ ai, kể cả nhân viên hỗ trợ.
                                    </td>
                                </tr>
                            </table>

                            <!-- Divider -->
                            <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin: 0 0 18px 0;">
                                <tr>
                                    <td style="border-top: 1px solid #E5E7EB; font-size: 0; line-height: 0;">&nbsp;</td>
                                </tr>
                            </table>

                            <!-- Signature -->
                            <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
                                <tr>
                                    ${signatureLogoRow}
                                    <td valign="middle">
                                        <div style="font-size: 13px; font-weight: 700; color: #111827; line-height: 1.4;">
                                            FACA Library &amp; Inventory Management System
                                        </div>
                                        <div style="font-size: 12px; color: #6B7280; line-height: 1.4;">
                                            LG Innotek Vietnam · Internal Engineering Support
                                        </div>
                                    </td>
                                </tr>
                            </table>
                        </td>
                    </tr>

                    <!-- Footer -->
                    <tr>
                        <td style="background-color: #F9FAFB; border-top: 1px solid #E5E7EB; padding: 14px 24px;">
                            <p style="margin: 0; font-size: 12px; line-height: 1.55; color: #6B7280;">
                                Nếu bạn không yêu cầu đặt lại mật khẩu, vui lòng bỏ qua email này — mật khẩu hiện tại của bạn vẫn an toàn và không thay đổi. Đây là email tự động, vui lòng không phản hồi.
                            </p>
                        </td>
                    </tr>
                </table>
            </td>
        </tr>
    </table>
</body>
</html>`;

    const text = [
        'FACA Library — Khôi phục mật khẩu',
        '',
        `Mã xác thực OTP của bạn là: ${otpCode}`,
        `Mã có hiệu lực trong ${ttlMinutes} phút. Tuyệt đối không chia sẻ mã này cho bất kỳ ai.`,
        '',
        'FACA Library & Inventory Management System — LG Innotek Vietnam',
        'Nếu bạn không yêu cầu đặt lại mật khẩu, vui lòng bỏ qua email này.',
    ].join('\n');

    const mailOptions = {
        from: SMTP_FROM,
        to: toEmail,
        subject: 'Mã xác thực khôi phục mật khẩu (OTP) — FACA Library',
        text,
        html,
        attachments,
    };

    try {
        const info = await getTransporter().sendMail(mailOptions);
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

