import { API_URL, getAuthHeaders } from './apiClient';

const FIRST_BYTE_TIMEOUT_MS = 30000; // 30 giây nếu không nhận byte đầu tiên

/**
 * Gọi API SSE Streaming POST /api/assistant/chat bằng fetch + ReadableStream.
 * - Có client-side timeout 30s cho byte dữ liệu đầu tiên để không bao giờ kẹt UI.
 * - Parse buffer từng dòng `data: ...` giữ phần dư giữa các chunk.
 * - Nếu stream đóng mà không có delta hoặc error nào -> chủ động báo lỗi.
 */
export async function streamAssistantChat({
    message,
    history = [],
    lang = 'vi',
    signal,
    onDelta,
    onDone,
    onError,
}) {
    const controller = new AbortController();
    let timedOut = false;
    let gotFirstByte = false;
    let receivedDelta = false;
    let receivedError = false;

    const onExternalAbort = () => controller.abort();
    if (signal) {
        if (signal.aborted) {
            controller.abort();
        } else {
            signal.addEventListener('abort', onExternalAbort, { once: true });
        }
    }

    const firstByteTimer = window.setTimeout(() => {
        if (!gotFirstByte) {
            timedOut = true;
            controller.abort();
        }
    }, FIRST_BYTE_TIMEOUT_MS);

    const clearFirstByteTimer = () => {
        gotFirstByte = true;
        window.clearTimeout(firstByteTimer);
    };

    try {
        const response = await fetch(`${API_URL}/assistant/chat`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Accept: 'text/event-stream',
                'x-no-compression': '1',
                ...getAuthHeaders(),
            },
            body: JSON.stringify({ message, history, lang }),
            signal: controller.signal,
        });

        clearFirstByteTimer();

        if (!response.ok) {
            let errorMessage = 'Không thể kết nối Trợ lý FACTS.';
            try {
                const errJson = await response.json();
                if (errJson?.message) errorMessage = errJson.message;
            } catch {
                // Bỏ qua lỗi parse JSON nếu server trả plain text
            }
            receivedError = true;
            onError?.(errorMessage);
            onDone?.();
            return;
        }

        if (!response.body) {
            receivedError = true;
            onError?.('Trình duyệt không hỗ trợ đọc luồng phản hồi (ReadableStream).');
            onDone?.();
            return;
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';
        let finished = false;

        const processLine = (rawLine) => {
            const line = rawLine.trim();
            if (!line.startsWith('data:')) return;
            const jsonStr = line.slice(5).trim();
            if (!jsonStr) return;
            try {
                const payload = JSON.parse(jsonStr);
                if (typeof payload.delta === 'string' && payload.delta.length > 0) {
                    receivedDelta = true;
                    onDelta?.(payload.delta);
                }
                if (payload.error) {
                    receivedError = true;
                    onError?.(payload.error);
                }
                if (payload.done) {
                    finished = true;
                }
            } catch {
                // Bỏ qua chunk JSON không hợp lệ
            }
        };

        try {
            while (!finished) {
                const { value, done } = await reader.read();
                if (done) break;
                buffer += decoder.decode(value, { stream: true });

                const lines = buffer.split(/\r?\n/);
                buffer = lines.pop() || '';
                for (const line of lines) {
                    if (line.trim()) processLine(line);
                }
            }

            if (buffer.trim()) {
                processLine(buffer);
            }

            if (!receivedDelta && !receivedError && !signal?.aborted) {
                onError?.('Không nhận được phản hồi từ Trợ lý FACTS. Vui lòng thử lại.');
            }
            onDone?.();
        } finally {
            try {
                reader.releaseLock();
            } catch {
                // ignore
            }
        }
    } catch (err) {
        clearFirstByteTimer();
        if (timedOut) {
            onError?.('Hết thời gian chờ phản hồi (30 giây). Vui lòng bấm Thử lại.');
            onDone?.();
            return;
        }
        if (signal?.aborted || err?.name === 'AbortError') {
            onDone?.();
            return;
        }
        onError?.(err?.message || 'Lỗi kết nối tới Trợ lý FACTS. Vui lòng thử lại.');
        onDone?.();
    } finally {
        window.clearTimeout(firstByteTimer);
        if (signal) {
            signal.removeEventListener('abort', onExternalAbort);
        }
    }
}
