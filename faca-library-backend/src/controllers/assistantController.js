// ============================================================================
// controllers/assistantController.js
// POST /api/assistant/chat — SSE Streaming response + per-user rate limiting.
// Đảm bảo luôn đóng stream trong mọi nhánh (try / catch / finally).
// ============================================================================
const {
  MAX_MESSAGE_LENGTH,
  streamGuideReply,
  classifyGeminiError,
} = require('../services/assistantService');

const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX_REQUESTS = 20;
const userRateBuckets = new Map();

function checkRateLimit(userKey) {
  const now = Date.now();
  const prev = userRateBuckets.get(userKey) || [];
  const recent = prev.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);

  if (recent.length >= RATE_LIMIT_MAX_REQUESTS) {
    userRateBuckets.set(userKey, recent);
    const retryAfterSec = Math.max(
      1,
      Math.ceil((RATE_LIMIT_WINDOW_MS - (now - recent[0])) / 1000)
    );
    return { allowed: false, retryAfterSec };
  }

  recent.push(now);
  userRateBuckets.set(userKey, recent);

  if (userRateBuckets.size > 500) {
    for (const [k, list] of userRateBuckets.entries()) {
      const alive = list.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
      if (alive.length === 0) userRateBuckets.delete(k);
      else userRateBuckets.set(k, alive);
    }
  }

  return { allowed: true, retryAfterSec: 0 };
}

function writeSseEvent(res, payload) {
  if (res.writableEnded || res.destroyed) return;
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
  if (typeof res.flush === 'function') {
    res.flush();
  }
}

async function chatStream(req, res) {
  const body = req.body || {};
  const rawMessage = typeof body.message === 'string' ? body.message.trim() : '';
  const history = Array.isArray(body.history) ? body.history : [];
  const lang = ['vi', 'en', 'ko'].includes(String(body.lang || '').toLowerCase())
    ? String(body.lang).toLowerCase()
    : 'vi';

  if (!rawMessage) {
    return res.status(400).json({
      success: false,
      code: 'EMPTY_MESSAGE',
      message: 'Vui lòng nhập câu hỏi.',
    });
  }

  if (rawMessage.length > MAX_MESSAGE_LENGTH) {
    return res.status(400).json({
      success: false,
      code: 'MESSAGE_TOO_LONG',
      message: `Câu hỏi vượt quá giới hạn ${MAX_MESSAGE_LENGTH} ký tự.`,
    });
  }

  const userKey = String(
    req.user?.userId ?? req.user?.user_id ?? req.user?.id ?? req.ip ?? 'anon'
  );
  const rate = checkRateLimit(userKey);
  if (!rate.allowed) {
    res.setHeader('Retry-After', String(rate.retryAfterSec));
    return res.status(429).json({
      success: false,
      code: 'RATE_LIMITED',
      message: `Bạn đang gửi câu hỏi quá nhanh (tối đa ${RATE_LIMIT_MAX_REQUESTS} câu/phút). Vui lòng thử lại sau ${rate.retryAfterSec} giây.`,
    });
  }

  // Thiết lập SSE headers & đẩy header xuống ngay (tuyệt đối không gọi res.status().json() sau bước này)
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') {
    res.flushHeaders();
  }
  res.write(': connected\n\n');
  if (typeof res.flush === 'function') {
    res.flush();
  }

  let clientClosed = false;
  const reqAbortController = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) {
      clientClosed = true;
      reqAbortController.abort();
    }
  });

  console.log(
    `[Assistant] start user=${userKey} lang=${lang} len=${rawMessage.length} history=${history.length}`
  );

  let chunksSent = 0;
  try {
    for await (const delta of streamGuideReply({
      message: rawMessage,
      history,
      lang,
      signal: reqAbortController.signal,
    })) {
      if (clientClosed || res.writableEnded || res.destroyed) break;
      chunksSent += 1;
      writeSseEvent(res, { delta });
    }

    if (!clientClosed && !res.writableEnded && !res.destroyed) {
      if (chunksSent === 0) {
        writeSseEvent(res, {
          error: 'Trợ lý chưa nhận được nội dung phản hồi từ AI. Vui lòng thử lại.',
          code: 'EMPTY_RESPONSE',
          done: true,
        });
      } else {
        writeSseEvent(res, { done: true });
      }
    }
    console.log(`[Assistant] done user=${userKey} chunksSent=${chunksSent} aborted=${clientClosed}`);
  } catch (err) {
    if (!clientClosed && !reqAbortController.signal.aborted) {
      const classified = classifyGeminiError(err, lang);
      console.error(
        `[Assistant] error code=${classified.code} status=${err?.status || classified.status}:`,
        err?.message || err
      );
      writeSseEvent(res, {
        error: classified.message,
        code: classified.code,
        done: true,
      });
    }
  } finally {
    if (!res.writableEnded && !res.destroyed) {
      res.end();
    }
  }
}

module.exports = {
  chatStream,
};
