import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
    Bot,
    RotateCcw,
    Send,
    Sparkles,
    Square,
    X,
} from 'lucide-react';
import { streamAssistantChat } from '../../services/assistantService';

const MAX_MESSAGE_CHARS = 1000;
const MAX_HISTORY_TO_SEND = 8;

const ASSISTANT_AVATAR_URL =
    'https://media.istockphoto.com/id/2160314881/vector/robot-head-with-speech-bubble-in-red-circle.jpg?s=612x612&w=0&k=20&c=_W2UWcukcw9VXNFVhUvW52SV3Lj50W3YrWomx0flSvY=';

/**
 * Ảnh đại diện Trợ lý FACTS với fallback an toàn sang icon Bot nếu ảnh ngoài không tải được.
 */
function AssistantAvatar({ className = 'h-9 w-9', iconClassName = 'h-4 w-4', alt = 'FACTS Assistant' }) {
    const [failed, setFailed] = useState(false);

    if (failed) {
        return (
            <span
                className={`inline-flex shrink-0 items-center justify-center rounded-full bg-[#C8102E] text-white ${className}`}
                aria-hidden="true"
            >
                <Bot className={iconClassName} />
            </span>
        );
    }

    return (
        <span className={`inline-flex shrink-0 overflow-hidden rounded-full ${className}`}>
            <img
                src={ASSISTANT_AVATAR_URL}
                alt={alt}
                onError={() => setFailed(true)}
                className="h-full w-full scale-[1.16] object-cover"
            />
        </span>
    );
}

/**
 * Render inline Markdown gọn nhẹ:
 * - Link Markdown `[label](/route)` -> nút điều hướng SPA nội bộ (không reload trang)
 * - In đậm `**text**`
 * - In nghiêng `*text*` (hỗ trợ lồng `**bold**` hoặc `` `code` `` bên trong)
 * - Inline code / badge trạng thái `` `code` ``
 */
function renderInlineMarkdown(text, onNavigateInternal) {
    const tokenRegex =
        /(\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*|`[^`]+`|\*(?!\s|\*)(?:[^*]|\*\*[^*]+\*\*)+?(?<!\s)\*)/g;
    const parts = String(text || '').split(tokenRegex);

    return parts.map((part, idx) => {
        if (!part) return null;

        // Link Markdown: [label](href)
        const linkMatch = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
        if (linkMatch) {
            const label = linkMatch[1];
            const href = linkMatch[2].trim();
            if (href.startsWith('/')) {
                return (
                    <button
                        key={idx}
                        type="button"
                        onClick={() => onNavigateInternal(href)}
                        className="inline cursor-pointer font-medium text-[#C8102E] underline decoration-[#C8102E]/40 underline-offset-2 transition-colors hover:text-[#A50034] hover:decoration-[#A50034] dark:text-rose-400 dark:hover:text-rose-300"
                    >
                        {label}
                    </button>
                );
            }
            if (/^https?:\/\//i.test(href)) {
                return (
                    <a
                        key={idx}
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-medium text-[#C8102E] underline underline-offset-2 hover:text-[#A50034] dark:text-rose-400"
                    >
                        {label}
                    </a>
                );
            }
            return <span key={idx}>{label}</span>;
        }

        // In đậm: **text**
        if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
            return (
                <strong key={idx} className="font-semibold text-slate-900 dark:text-slate-100">
                    {part.slice(2, -2)}
                </strong>
            );
        }

        // Inline code / Badge trạng thái: `code`
        if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
            return (
                <code
                    key={idx}
                    className="rounded border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-800 dark:border-slate-600 dark:bg-slate-700 dark:text-slate-100"
                >
                    {part.slice(1, -1)}
                </code>
            );
        }

        // In nghiêng: *text* (hỗ trợ lồng **bold** hoặc `code` bên trong)
        if (part.startsWith('*') && part.endsWith('*') && part.length > 2 && !part.startsWith('**')) {
            return (
                <em key={idx} className="italic text-slate-700 dark:text-slate-300">
                    {renderInlineMarkdown(part.slice(1, -1), onNavigateInternal)}
                </em>
            );
        }

        return <Fragment key={idx}>{part}</Fragment>;
    });
}

/**
 * Render block Markdown gọn nhẹ cho tin nhắn của Trợ lý:
 * hỗ trợ danh sách đánh số, gạch đầu dòng, ghi chú in nghiêng và đoạn văn.
 */
function AssistantMarkdown({ content, onNavigateInternal }) {
    const lines = String(content || '').split(/\r?\n/);
    const elements = [];
    let listBuffer = [];
    let listType = null; // 'ol' | 'ul'

    const flushList = (keyPrefix) => {
        if (listBuffer.length === 0) return;
        const Tag = listType === 'ol' ? 'ol' : 'ul';
        const listCls =
            listType === 'ol'
                ? 'my-1.5 ml-4 list-decimal space-y-1'
                : 'my-1.5 ml-4 list-disc space-y-1';
        elements.push(
            <Tag key={`${keyPrefix}-list`} className={listCls}>
                {listBuffer.map((itemText, i) => (
                    <li key={i} className="leading-relaxed">
                        {renderInlineMarkdown(itemText, onNavigateInternal)}
                    </li>
                ))}
            </Tag>,
        );
        listBuffer = [];
        listType = null;
    };

    lines.forEach((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line) {
            flushList(`empty-${idx}`);
            return;
        }

        // Xử lý dòng ghi chú bọc trong * ... * (kể cả có khoảng trắng sau * đầu hoặc lồng **bold** bên trong)
        const italicNoteMatch = line.match(/^\*(?!\*)\s*(.+?)\s*\*([.,;!?])?$/);
        if (italicNoteMatch) {
            flushList(`italic-${idx}`);
            const inner = `${italicNoteMatch[1].trim()}${italicNoteMatch[2] || ''}`;
            elements.push(
                <p
                    key={`it-${idx}`}
                    className="my-1 italic leading-relaxed text-slate-600 dark:text-slate-300"
                >
                    {renderInlineMarkdown(inner, onNavigateInternal)}
                </p>,
            );
            return;
        }

        const olMatch = line.match(/^\d+\.\s+(.*)$/);
        if (olMatch) {
            if (listType && listType !== 'ol') flushList(`switch-${idx}`);
            listType = 'ol';
            listBuffer.push(olMatch[1]);
            return;
        }

        const ulMatch = line.match(/^[-*•]\s+(.*)$/);
        if (ulMatch) {
            if (listType && listType !== 'ul') flushList(`switch-${idx}`);
            listType = 'ul';
            // Dọn dấu * đơn lẻ bị sót cuối dòng nếu AI lỡ đóng dấu nghiêng
            const cleanedItem = ulMatch[1].replace(/(?<!\*)\*([.,;!?])?$/, '$1').trim();
            listBuffer.push(cleanedItem);
            return;
        }

        flushList(`p-${idx}`);

        const headingMatch = line.match(/^#{1,3}\s+(.*)$/);
        if (headingMatch) {
            elements.push(
                <div
                    key={`h-${idx}`}
                    className="mt-2 mb-1 text-[13px] font-bold text-slate-900 dark:text-slate-100"
                >
                    {renderInlineMarkdown(headingMatch[1], onNavigateInternal)}
                </div>,
            );
            return;
        }

        elements.push(
            <p key={`p-${idx}`} className="my-1 leading-relaxed">
                {renderInlineMarkdown(line, onNavigateInternal)}
            </p>,
        );
    });

    flushList('end');

    return <div className="space-y-0.5 text-[13px] leading-relaxed">{elements}</div>;
}

export default function FactsAssistantWidget() {
    const { t, i18n } = useTranslation();
    const navigate = useNavigate();

    const [open, setOpen] = useState(false);
    const [messages, setMessages] = useState([]);
    const [input, setInput] = useState('');
    const [streaming, setStreaming] = useState(false);

    const abortRef = useRef(null);
    const scrollEndRef = useRef(null);
    const textareaRef = useRef(null);
    const msgSeqRef = useRef(0);

    const currentLang = useMemo(() => {
        const code = String(i18n.language || 'vi').slice(0, 2).toLowerCase();
        return ['vi', 'en', 'ko'].includes(code) ? code : 'vi';
    }, [i18n.language]);

    const suggestions = useMemo(
        () => [
            t('assistant.q1'),
            t('assistant.q2'),
            t('assistant.q3'),
            t('assistant.q4'),
        ],
        [t],
    );

    useEffect(() => {
        if (open) {
            scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
        }
    }, [messages, open, streaming]);

    useEffect(() => {
        if (open) {
            const timer = window.setTimeout(() => textareaRef.current?.focus(), 120);
            return () => window.clearTimeout(timer);
        }
        return undefined;
    }, [open]);

    // Dọn AbortController khi unmount
    useEffect(
        () => () => {
            abortRef.current?.abort();
        },
        [],
    );

    const handleStop = () => {
        abortRef.current?.abort();
        abortRef.current = null;
        setStreaming(false);
        setMessages((prev) => {
            if (prev.length === 0) return prev;
            const next = [...prev];
            const last = next[next.length - 1];
            if (last.role === 'assistant' && !last.content) {
                next[next.length - 1] = {
                    ...last,
                    content: t('assistant.stoppedNote'),
                };
            }
            return next;
        });
    };

    const handleReset = () => {
        if (streaming) {
            abortRef.current?.abort();
            abortRef.current = null;
            setStreaming(false);
        }
        setMessages([]);
        setInput('');
    };

    const handleNavigateInternal = (path) => {
        navigate(path);
    };

    const sendQuestion = async (rawText) => {
        const text = String(rawText ?? input).trim();
        if (!text || streaming) return;
        const safeText = text.slice(0, MAX_MESSAGE_CHARS);

        const historyPayload = messages
            .filter((m) => !m.isError && m.content)
            .slice(-MAX_HISTORY_TO_SEND)
            .map((m) => ({ role: m.role, content: m.content }));

        msgSeqRef.current += 1;
        const userId = `u-${msgSeqRef.current}`;
        msgSeqRef.current += 1;
        const assistantId = `a-${msgSeqRef.current}`;

        const userMsg = {
            id: userId,
            role: 'user',
            content: safeText,
        };
        const assistantPlaceholder = {
            id: assistantId,
            role: 'assistant',
            content: '',
            isError: false,
            retryQuestion: safeText,
        };

        setMessages((prev) => [...prev, userMsg, assistantPlaceholder]);
        setInput('');
        setStreaming(true);

        const controller = new AbortController();
        abortRef.current = controller;

        try {
            await streamAssistantChat({
                message: safeText,
                history: historyPayload,
                lang: currentLang,
                signal: controller.signal,
                onDelta: (delta) => {
                    setMessages((prev) =>
                        prev.map((m) =>
                            m.id === assistantId
                                ? { ...m, content: `${m.content}${delta}` }
                                : m,
                        ),
                    );
                },
                onError: (errMsg) => {
                    setMessages((prev) =>
                        prev.map((m) =>
                            m.id === assistantId
                                ? {
                                      ...m,
                                      content: m.content
                                          ? `${m.content}\n\n${errMsg}`
                                          : errMsg,
                                      isError: true,
                                  }
                                : m,
                        ),
                    );
                },
                onDone: () => {
                    setStreaming(false);
                },
            });
        } catch (err) {
            if (err?.name !== 'AbortError') {
                const fallback = err?.message || 'Không thể kết nối Trợ lý FACTS.';
                setMessages((prev) =>
                    prev.map((m) =>
                        m.id === assistantId
                            ? { ...m, content: fallback, isError: true }
                            : m,
                    ),
                );
            }
        } finally {
            if (abortRef.current === controller) {
                abortRef.current = null;
            }
            setStreaming(false);
        }
    };

    const handleKeyDown = (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            sendQuestion();
        }
    };

    return (
        <div className="help-no-print">
            {/* Floating Chat Panel */}
            {open && (
                <div
                    role="dialog"
                    aria-label={t('assistant.title')}
                    className="fixed bottom-20 right-3 z-50 flex h-[540px] max-h-[80vh] w-[calc(100vw-24px)] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl sm:right-6 sm:w-[388px] dark:border-slate-800 dark:bg-slate-900"
                >
                    {/* Header */}
                    <div className="flex shrink-0 items-center justify-between border-b border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
                        <div className="flex min-w-0 items-center gap-2.5">
                            <AssistantAvatar
                                className="h-9 w-9 border border-slate-200/80 dark:border-slate-700"
                                iconClassName="h-5 w-5"
                                alt={t('assistant.title')}
                            />
                            <div className="min-w-0">
                                <div className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                                    {t('assistant.title')}
                                </div>
                                <div className="flex items-center gap-1.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                                    <span className="truncate">{t('assistant.online')}</span>
                                </div>
                            </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                            <button
                                type="button"
                                onClick={handleReset}
                                title={t('assistant.resetChat')}
                                aria-label={t('assistant.resetChat')}
                                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                            >
                                <RotateCcw className="h-4 w-4" />
                            </button>
                            <button
                                type="button"
                                onClick={() => setOpen(false)}
                                title={t('assistant.close')}
                                aria-label={t('assistant.close')}
                                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                            >
                                <X className="h-4 w-4" />
                            </button>
                        </div>
                    </div>

                    {/* Messages Body */}
                    <div className="facts-assistant-scroll flex-1 overflow-y-auto bg-slate-50/70 px-3.5 py-3 dark:bg-slate-950/50">
                        {messages.length === 0 ? (
                            <div className="flex h-full flex-col justify-between py-1.5">
                                <div className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-800/90">
                                    <div className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-[#FDECEC] px-2.5 py-1 text-[11px] font-semibold text-[#C8102E] dark:bg-rose-950/60 dark:text-rose-300">
                                        <Sparkles className="h-3.5 w-3.5" />
                                        <span>FACTS Guide AI</span>
                                    </div>
                                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                                        {t('assistant.welcomeTitle')}
                                    </h3>
                                    <p className="mt-1 text-xs leading-5 text-slate-600 dark:text-slate-300">
                                        {t('assistant.welcomeDesc')}
                                    </p>
                                </div>

                                <div className="mt-3 space-y-2">
                                    {suggestions.map((q, idx) => (
                                        <button
                                            key={idx}
                                            type="button"
                                            onClick={() => sendQuestion(q)}
                                            className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border border-slate-200/90 bg-white px-3 py-2 text-left text-xs font-medium text-slate-700 shadow-xs transition-all hover:border-[#C8102E]/40 hover:bg-[#FDECEC]/60 hover:text-[#C8102E] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-rose-500/50 dark:hover:bg-rose-950/30 dark:hover:text-rose-300"
                                        >
                                            <span className="line-clamp-2">{q}</span>
                                            <Send className="h-3.5 w-3.5 shrink-0 opacity-60" />
                                        </button>
                                    ))}
                                </div>
                            </div>
                        ) : (
                            <div className="space-y-3">
                                {messages.map((msg, idx) => {
                                    const isUser = msg.role === 'user';
                                    const isLastAssistant =
                                        !isUser && idx === messages.length - 1 && streaming;

                                    if (isUser) {
                                        return (
                                            <div key={msg.id} className="flex justify-end">
                                                <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-[#C8102E] px-3.5 py-2 text-[13px] leading-relaxed text-white shadow-sm">
                                                    {msg.content}
                                                </div>
                                            </div>
                                        );
                                    }

                                    return (
                                        <div key={msg.id} className="flex items-start gap-2">
                                            <AssistantAvatar
                                                className="mt-0.5 h-7 w-7 border border-slate-200/80 dark:border-slate-700"
                                                iconClassName="h-3.5 w-3.5"
                                                alt="Bot"
                                            />
                                            <div
                                                className={`max-w-[84%] rounded-2xl rounded-tl-sm border px-3.5 py-2 shadow-sm ${
                                                    msg.isError
                                                        ? 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200'
                                                        : 'border-slate-200/80 bg-white text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'
                                                }`}
                                            >
                                                {msg.content ? (
                                                    <>
                                                        <AssistantMarkdown
                                                            content={msg.content}
                                                            onNavigateInternal={handleNavigateInternal}
                                                        />
                                                        {msg.isError && msg.retryQuestion && !streaming && (
                                                            <button
                                                                type="button"
                                                                onClick={() => sendQuestion(msg.retryQuestion)}
                                                                className="mt-2 inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-rose-300 bg-white px-2.5 py-1 text-xs font-semibold text-[#C8102E] transition-colors hover:bg-[#FDECEC] dark:border-rose-700 dark:bg-slate-900 dark:text-rose-300 dark:hover:bg-rose-950/60"
                                                            >
                                                                <RotateCcw className="h-3 w-3" />
                                                                <span>{t('assistant.retry')}</span>
                                                            </button>
                                                        )}
                                                    </>
                                                ) : isLastAssistant ? (
                                                    <div className="flex items-center gap-2 py-0.5 text-xs text-slate-500 dark:text-slate-400">
                                                        <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-[#C8102E]" />
                                                        <span>{t('assistant.thinking')}</span>
                                                    </div>
                                                ) : null}
                                            </div>
                                        </div>
                                    );
                                })}
                                <div ref={scrollEndRef} />
                            </div>
                        )}
                    </div>

                    {/* Footer Input */}
                    <div className="shrink-0 border-t border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
                        <div className="flex items-end gap-2">
                            <textarea
                                ref={textareaRef}
                                rows={1}
                                value={input}
                                maxLength={MAX_MESSAGE_CHARS}
                                onChange={(e) => setInput(e.target.value)}
                                onKeyDown={handleKeyDown}
                                placeholder={t('assistant.inputPlaceholder')}
                                disabled={streaming}
                                className="max-h-24 min-h-[38px] flex-1 resize-none rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[13px] text-slate-800 placeholder:text-slate-400 transition-colors focus:border-[#C8102E] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#C8102E]/15 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-rose-500 dark:focus:bg-slate-900"
                            />
                            {streaming ? (
                                <button
                                    type="button"
                                    onClick={handleStop}
                                    title={t('assistant.stop')}
                                    aria-label={t('assistant.stop')}
                                    className="flex h-[38px] w-[38px] shrink-0 cursor-pointer items-center justify-center rounded-lg bg-slate-800 text-white transition-colors hover:bg-slate-900 dark:bg-slate-700 dark:hover:bg-slate-600"
                                >
                                    <Square className="h-3.5 w-3.5 fill-current" />
                                </button>
                            ) : (
                                <button
                                    type="button"
                                    onClick={() => sendQuestion()}
                                    disabled={!input.trim()}
                                    title={t('assistant.send')}
                                    aria-label={t('assistant.send')}
                                    className="flex h-[38px] w-[38px] shrink-0 cursor-pointer items-center justify-center rounded-lg bg-[#C8102E] text-white transition-colors hover:bg-[#A50034] disabled:cursor-not-allowed disabled:bg-[#C8102E]/40"
                                >
                                    <Send className="h-4 w-4" />
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* Floating Action Button (FAB) */}
            <button
                type="button"
                onClick={() => setOpen((prev) => !prev)}
                aria-label={t('assistant.fabTooltip')}
                title={t('assistant.fabTooltip')}
                className={
                    open
                        ? 'fixed bottom-6 right-6 z-50 flex h-12 w-12 cursor-pointer items-center justify-center rounded-full bg-[#C8102E] text-white shadow-lg transition-all duration-200 hover:scale-105 hover:bg-[#A50034] hover:shadow-xl focus:outline-none focus:ring-2 focus:ring-[#C8102E]/40 focus:ring-offset-2'
                        : 'fixed bottom-6 right-6 z-50 flex h-12 w-12 cursor-pointer items-center justify-center overflow-hidden rounded-full shadow-lg ring-2 ring-white transition-transform duration-200 hover:scale-105 hover:shadow-xl focus:outline-none focus:ring-2 focus:ring-[#C8102E]/40 focus:ring-offset-2 dark:ring-slate-800'
                }
            >
                {open ? (
                    <X className="h-5 w-5" />
                ) : (
                    <AssistantAvatar
                        className="h-12 w-12"
                        iconClassName="h-5 w-5"
                        alt={t('assistant.fabTooltip')}
                    />
                )}
            </button>
        </div>
    );
}
