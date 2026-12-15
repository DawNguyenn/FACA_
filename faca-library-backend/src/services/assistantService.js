// ============================================================================
// services/assistantService.js
// Tầng dịch vụ AI tách biệt cho FACTS Guide Assistant (Giai đoạn 1: Pure Guide).
// - Phản hồi tức thì (<100ms, 0 token) cho 4 câu hỏi gợi ý sẵn.
// - Cache RAM 10 phút cho các câu hỏi lặp lại y hệt.
// - Hard timeout 25s + Auto Fallback Model + tắt Thinking Mode cho model hỗ trợ.
// - Kiến trúc mở: sẵn sàng truyền `tools` (Function Calling DB) ở Giai đoạn 2.
// ============================================================================
const {
  buildSystemInstruction,
  normalizeQuestionKey,
  matchPresetAnswer,
} = require('./factsGuideKnowledge');

const MAX_MESSAGE_LENGTH = 1000;
const MAX_HISTORY_MESSAGES = 8;
const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
const FALLBACK_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-2.5-flash-lite',
  'gemini-2.5-flash',
];
const HARD_TIMEOUT_MS = 25000;
const RESPONSE_CACHE_TTL_MS = 10 * 60 * 1000; // 10 phút
const MAX_CACHE_ENTRIES = 200;

let genaiModulePromise = null;
let cachedClient = null;
let cachedApiKey = null;

// RAM cache: key = `${lang}::${normalizedQuestion}` -> { text, expiresAt }
const responseCache = new Map();

function getCachedResponse(message, lang) {
  const key = `${lang}::${normalizeQuestionKey(message)}`;
  const entry = responseCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    responseCache.delete(key);
    return null;
  }
  return entry.text;
}

function setCachedResponse(message, lang, text) {
  const clean = String(text || '').trim();
  if (!clean) return;
  const key = `${lang}::${normalizeQuestionKey(message)}`;
  responseCache.set(key, { text: clean, expiresAt: Date.now() + RESPONSE_CACHE_TTL_MS });

  if (responseCache.size > MAX_CACHE_ENTRIES) {
    const now = Date.now();
    for (const [k, v] of responseCache.entries()) {
      if (now > v.expiresAt) responseCache.delete(k);
    }
    while (responseCache.size > MAX_CACHE_ENTRIES) {
      const oldestKey = responseCache.keys().next().value;
      if (oldestKey === undefined) break;
      responseCache.delete(oldestKey);
    }
  }
}

async function getGenAIClient() {
  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    const err = new Error('Trợ lý AI chưa được cấu hình GEMINI_API_KEY trên máy chủ.');
    err.code = 'MISSING_API_KEY';
    err.status = 503;
    throw err;
  }

  if (cachedClient && cachedApiKey === apiKey) {
    return cachedClient;
  }

  if (!genaiModulePromise) {
    genaiModulePromise = import('@google/genai');
  }
  const mod = await genaiModulePromise;
  const GoogleGenAI = mod.GoogleGenAI || mod.default?.GoogleGenAI;
  if (!GoogleGenAI) {
    const err = new Error('Không khởi tạo được SDK @google/genai.');
    err.code = 'SDK_INIT_ERROR';
    err.status = 500;
    throw err;
  }

  cachedClient = new GoogleGenAI({ apiKey });
  cachedApiKey = apiKey;
  return cachedClient;
}

function normalizeHistory(history) {
  if (!Array.isArray(history) || history.length === 0) return [];

  const sliced = history.slice(-MAX_HISTORY_MESSAGES);
  const contents = [];

  for (const item of sliced) {
    if (!item || typeof item !== 'object') continue;
    const rawText = String(item.content ?? item.text ?? '').trim();
    if (!rawText) continue;

    const rawRole = String(item.role || '').toLowerCase();
    const role = rawRole === 'assistant' || rawRole === 'model' ? 'model' : 'user';
    const text = rawText.slice(0, MAX_MESSAGE_LENGTH * 2);

    if (contents.length > 0 && contents[contents.length - 1].role === role) {
      contents[contents.length - 1].parts[0].text += `\n${text}`;
    } else {
      contents.push({ role, parts: [{ text }] });
    }
  }

  while (contents.length > 0 && contents[0].role !== 'user') {
    contents.shift();
  }

  return contents;
}

function supportsZeroThinkingBudget(modelName) {
  const m = String(modelName || '').toLowerCase();
  // gemini-2.5-* và gemini-3.1-* hỗ trợ thinkingBudget: 0; gemini-3.5-flash-lite trả 400 nếu truyền thinkingBudget
  return m.startsWith('gemini-2.5-') || m.startsWith('gemini-3.1-');
}

function classifyGeminiError(err, lang = 'vi') {
  const isEn = String(lang || '').toLowerCase() === 'en';
  const isKo = String(lang || '').toLowerCase() === 'ko';

  if (err?.code === 'MISSING_API_KEY') {
    return {
      code: 'MISSING_API_KEY',
      status: 503,
      message: isEn
        ? 'FACTS Assistant is not configured yet (missing GEMINI_API_KEY on server).'
        : isKo
          ? 'FACTS 도우미가 아직 설정되지 않았습니다 (서버에 GEMINI_API_KEY 누락).'
          : 'Trợ lý FACTS chưa được kích hoạt (thiếu GEMINI_API_KEY trên máy chủ). Vui lòng liên hệ Admin.',
    };
  }

  const rawMsg = String(err?.message || '');
  const status = Number(err?.status || err?.statusCode || 0);

  if (err?.code === 'TIMEOUT' || err?.name === 'TimeoutError' || /timed out/i.test(rawMsg)) {
    return {
      code: 'TIMEOUT',
      status: 504,
      message: isEn
        ? 'AI response timed out (25s). Please try again.'
        : isKo
          ? 'AI 응답 시간이 초과되었습니다(25초). 다시 시도해 주세요.'
          : 'AI phản hồi quá thời gian chờ (25 giây). Vui lòng bấm Thử lại.',
    };
  }

  if (
    status === 429 ||
    status === 503 ||
    /429|503|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|quota|rate limit/i.test(rawMsg)
  ) {
    return {
      code: 'QUOTA_EXCEEDED',
      status: status === 503 ? 503 : 429,
      message: isEn
        ? 'AI service is temporarily busy (quota/high demand). Please try again in a moment.'
        : isKo
          ? 'AI 서비스가 일시적으로 혼잡합니다. 잠시 후 다시 시도해 주세요.'
          : 'Hệ thống AI đang tạm thời quá tải hoặc chạm giới hạn lượt gọi. Vui lòng thử lại sau ít giây.',
    };
  }

  if (
    status === 400 ||
    status === 401 ||
    status === 403 ||
    /API_KEY_INVALID|API key not valid|permission denied/i.test(rawMsg)
  ) {
    return {
      code: 'INVALID_API_KEY',
      status: 502,
      message: isEn
        ? 'Invalid Gemini API key configuration on server.'
        : isKo
          ? '서버의 Gemini API 키 설정이 올바르지 않습니다.'
          : 'Khóa GEMINI_API_KEY trên máy chủ không hợp lệ. Vui lòng liên hệ Admin.',
    };
  }

  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|fetch failed|network/i.test(rawMsg)) {
    return {
      code: 'NETWORK_ERROR',
      status: 503,
      message: isEn
        ? 'Cannot reach Gemini AI service right now. Please check server network connectivity.'
        : isKo
          ? '현재 Gemini AI 서비스에 연결할 수 없습니다. 네트워크 상태를 확인해 주세요.'
          : 'Không thể kết nối tới dịch vụ AI lúc này (lỗi mạng). Vui lòng thử lại sau.',
    };
  }

  return {
    code: 'AI_ERROR',
    status: 500,
    message: isEn
      ? 'Assistant could not complete your request. Please try again.'
      : isKo
        ? '요청을 처리하는 중 오류가 발생했습니다. 다시 시도해 주세요.'
        : 'Trợ lý gặp sự cố khi tạo câu trả lời. Vui lòng thử lại.',
  };
}

/** Stream chuỗi có sẵn (preset / cache) theo từng cụm nhỏ để UI có hiệu ứng gõ mượt <80ms. */
async function* streamInstantText(fullText, signal) {
  const chunkSize = 48;
  for (let i = 0; i < fullText.length; i += chunkSize) {
    if (signal?.aborted) return;
    yield fullText.slice(i, i + chunkSize);
    await new Promise((r) => setTimeout(r, 4));
  }
}

/**
 * Async generator trả về từng chunk text theo thời gian thực.
 * Ưu tiên: (1) Preset 0ms -> (2) Cache 10 phút -> (3) Gemini SSE Streaming + Auto Fallback.
 */
async function* streamGuideReply({
  message,
  history = [],
  lang = 'vi',
  tools = undefined,
  signal = undefined,
}) {
  const isSingleTurn = !Array.isArray(history) || history.length === 0;

  // 1. Phản hồi tức thì (0ms, 0 token) cho 4 câu hỏi gợi ý mặc định
  const preset = matchPresetAnswer(message, lang);
  if (preset) {
    console.log(`[Assistant] preset hit (lang=${lang})`);
    yield* streamInstantText(preset, signal);
    return;
  }

  // 2. Cache RAM 10 phút cho câu hỏi đơn lặp lại y hệt
  if (isSingleTurn) {
    const cached = getCachedResponse(message, lang);
    if (cached) {
      console.log(`[Assistant] cache hit (lang=${lang})`);
      yield* streamInstantText(cached, signal);
      return;
    }
  }

  // 3. Gọi Gemini API Streaming với Auto Fallback & Hard Timeout 25s
  const ai = await getGenAIClient();
  const primaryModel = String(process.env.GEMINI_MODEL || DEFAULT_MODEL).trim() || DEFAULT_MODEL;
  const candidateModels = [
    primaryModel,
    ...FALLBACK_MODELS.filter((m) => m !== primaryModel),
  ];

  const contents = [
    ...normalizeHistory(history),
    { role: 'user', parts: [{ text: message }] },
  ];

  const baseConfig = {
    systemInstruction: buildSystemInstruction(lang),
    temperature: 0.3,
    maxOutputTokens: 600,
  };
  if (Array.isArray(tools) && tools.length > 0) {
    baseConfig.tools = tools;
  }

  let lastErr = null;

  for (const model of candidateModels) {
    if (signal?.aborted) return;

    const controller = new AbortController();
    let timedOut = false;
    let yieldedAny = false;
    let fullCollected = '';

    const onExternalAbort = () => controller.abort();
    if (signal) signal.addEventListener('abort', onExternalAbort, { once: true });

    const hardTimer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, HARD_TIMEOUT_MS);

    try {
      const modelConfig = {
        ...baseConfig,
        abortSignal: controller.signal,
      };
      if (supportsZeroThinkingBudget(model)) {
        modelConfig.thinkingConfig = { thinkingBudget: 0 };
      }

      console.log(`[Assistant] gemini model=${model}`);
      const stream = await ai.models.generateContentStream({
        model,
        contents,
        config: modelConfig,
      });

      for await (const chunk of stream) {
        if (signal?.aborted) return;
        const delta = typeof chunk?.text === 'string' ? chunk.text : '';
        if (delta) {
          yieldedAny = true;
          fullCollected += delta;
          yield delta;
        }
      }

      if (isSingleTurn && fullCollected.trim()) {
        setCachedResponse(message, lang, fullCollected);
      }
      return;
    } catch (err) {
      if (signal?.aborted) return;

      const status = Number(err?.status || err?.statusCode || 0);
      console.error(
        `[Assistant] Gemini call failed (model=${model}, status=${status || 'N/A'}, timedOut=${timedOut}):`,
        err?.message || err
      );

      if (timedOut) {
        const tErr = new Error(`Gemini request timed out after ${HARD_TIMEOUT_MS}ms`);
        tErr.code = 'TIMEOUT';
        tErr.status = 504;
        lastErr = tErr;
      } else {
        lastErr = err;
      }

      const isRetryable =
        !yieldedAny &&
        (timedOut ||
          status === 404 ||
          status === 429 ||
          status === 503 ||
          /404|429|503|NOT_FOUND|UNAVAILABLE|RESOURCE_EXHAUSTED|no longer available|high demand/i.test(
            String(err?.message || '')
          ));
      if (!isRetryable) {
        throw lastErr;
      }
    } finally {
      clearTimeout(hardTimer);
      if (signal) signal.removeEventListener('abort', onExternalAbort);
    }
  }

  throw lastErr || new Error('Không tìm thấy model Gemini khả dụng.');
}

module.exports = {
  MAX_MESSAGE_LENGTH,
  MAX_HISTORY_MESSAGES,
  streamGuideReply,
  classifyGeminiError,
};
