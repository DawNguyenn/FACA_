import { useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
    ArrowLeft,
    BookOpen,
    Boxes,
    Building2,
    Calendar,
    Camera,
    Check,
    CheckCircle2,
    Clock,
    Copy,
    Crop,
    FlaskConical,
    IdCard,
    Image as ImageIcon,
    Loader2,
    Lock,
    Mail,
    Package,
    Pencil,
    RotateCcw,
    Save,
    ShieldCheck,
    Upload,
    X,
} from 'lucide-react';
import BannerImageCropModal from '../admin/BannerImageCropModal';
import { resolveBannerImageUrl } from '../../services/heroBannerService';
import { uploadProfileCover } from '../../services/profileService';
import { toErrorMessage } from '../../services/apiClient';
import {
    loadImageMetaFromFile,
    loadImageMetaFromUrl,
    PROFILE_COVER_ASPECT_RATIO,
} from '../../utils/imageCropUtils';
import { ROLE_ID, ROLE_NAME } from '../../services/authUtils';
import {
    formatRelativeVnTime,
    formatVnDate,
    formatVnDateTime,
    formatVnTimeDate,
    isRecentlyOnline,
} from '../../utils/vnDateTime';
import { useToast } from '../../hooks/useToast';

const COVER_PRESETS = [
    {
        id: 'preset:lg-red',
        label: 'Đỏ LG Innotek',
        gradient: 'linear-gradient(135deg, #C8102E 0%, #8f0b20 55%, #1e293b 100%)',
        swatch: '#C8102E',
    },
    {
        id: 'preset:tech-blue',
        label: 'Xanh công nghệ',
        gradient: 'linear-gradient(135deg, #0f172a 0%, #1d4ed8 55%, #0284c7 100%)',
        swatch: '#1d4ed8',
    },
    {
        id: 'preset:emerald-lab',
        label: 'Xanh Lab',
        gradient: 'linear-gradient(135deg, #064e3b 0%, #059669 55%, #0f172a 100%)',
        swatch: '#059669',
    },
    {
        id: 'preset:carbon-dark',
        label: 'Xám than tối giản',
        gradient: 'linear-gradient(135deg, #111827 0%, #334155 60%, #1e293b 100%)',
        swatch: '#334155',
    },
    {
        id: 'preset:indigo-pro',
        label: 'Tím kỹ thuật',
        gradient: 'linear-gradient(135deg, #312e81 0%, #6d28d9 55%, #1e1b4b 100%)',
        swatch: '#6d28d9',
    },
];

const DEFAULT_COVER_GRADIENT = COVER_PRESETS[0].gradient;

const isValidUrl = (str) => {
    if (!str) return false;
    const trimmed = String(str).trim();
    if (/^\/uploads\//i.test(trimmed)) return true;
    try {
        new URL(trimmed);
        return true;
    } catch {
        return false;
    }
};

function getInitials(name, email) {
    const src = String(name || email || 'U').trim();
    const parts = src.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
        return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    }
    return src.slice(0, 2).toUpperCase();
}

function getModulePermissions(roleId) {
    const isAdmin = roleId === ROLE_ID.ADMIN;
    const canEditWh = roleId === ROLE_ID.ADMIN || roleId === ROLE_ID.WAREHOUSE;

    return [
        { key: 'faca', label: 'Thư viện FACA', granted: true, icon: BookOpen },
        { key: 'warehouse', label: 'Kho linh kiện', granted: true, icon: Boxes },
        { key: 'lab', label: 'Dữ liệu Lab', granted: true, icon: FlaskConical },
        { key: 'leftover', label: 'Dữ liệu Leftover', granted: true, icon: Package },
        { key: 'wh_edit', label: 'Chỉnh sửa Kho / Lab', granted: canEditWh, icon: Pencil },
        { key: 'npi_pm', label: 'Duyệt phiếu NPI', granted: isAdmin, icon: CheckCircle2 },
        { key: 'admin', label: 'Quản trị hệ thống', granted: isAdmin, icon: ShieldCheck },
    ];
}

export function EnterpriseProfileSkeleton() {
    return (
        <div className="min-h-[calc(100vh-64px)] bg-[#F5F6F8] py-7">
            <div className="mx-auto max-w-[1120px] px-4 sm:px-6 animate-pulse">
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                    <div className="h-[420px] rounded-2xl border border-[#E5E7EB] bg-white lg:col-span-4" />
                    <div className="h-[420px] rounded-2xl border border-[#E5E7EB] bg-white lg:col-span-8" />
                </div>
            </div>
        </div>
    );
}

/**
 * EnterpriseProfileView — Bố cục 2 cột chuẩn doanh nghiệp (max-width: 1120px) dùng chung cho
 * cả /profile (chính chủ) và /users/:userId (tra cứu nhân sự).
 * - Không chứa trường Ngôn ngữ (đã quản lý tập trung trên Header).
 * - Đồng bộ chiều cao giữa View Mode và Edit Mode để không giật layout.
 */
export default function EnterpriseProfileView({
    profile,
    isSelf = false,
    canEdit = false,
    allowInlineEdit = false,
    isEditing = false,
    saving = false,
    formData = null,
    onFormChange,
    onStartEdit,
    onCancelEdit,
    onSaveEdit,
    onEditRedirect,
    showBackButton = false,
}) {
    const navigate = useNavigate();
    const toast = useToast();
    const avatarInputRef = useRef(null);
    const coverInputRef = useRef(null);
    const coverFileInputRef = useRef(null);
    const [showAvatarEditor, setShowAvatarEditor] = useState(false);
    const [showCoverEditor, setShowCoverEditor] = useState(false);
    const [coverCropMeta, setCoverCropMeta] = useState(null);
    const [uploadingCover, setUploadingCover] = useState(false);
    const [copiedKey, setCopiedKey] = useState('');

    const activeData = isEditing && formData ? formData : profile || {};
    const roleId = Number(profile?.role_id) || ROLE_ID.USER;
    const roleName = profile?.role_name || ROLE_NAME[roleId] || 'User';
    const isActive =
        profile?.is_active !== false &&
        profile?.status !== 'inactive' &&
        profile?.status !== 'blocked';

    const permissions = useMemo(() => getModulePermissions(roleId), [roleId]);
    const grantedCount = useMemo(
        () => permissions.filter((p) => p.granted).length,
        [permissions],
    );

    const previewAvatar = useMemo(() => {
        const url = activeData.avatar_url || '';
        return isValidUrl(url) ? url : null;
    }, [activeData.avatar_url]);

    const coverValue = String(activeData.cover_url || '').trim();
    const matchedPreset = useMemo(
        () => COVER_PRESETS.find((p) => p.id === coverValue) || null,
        [coverValue],
    );
    const previewCoverImage = useMemo(() => {
        if (matchedPreset || !isValidUrl(coverValue)) return null;
        return resolveBannerImageUrl(coverValue);
    }, [matchedPreset, coverValue]);
    const activeCoverGradient = matchedPreset?.gradient || DEFAULT_COVER_GRADIENT;

    // Chấm xanh trực tuyến: chính chủ đang mở trang hoặc hoạt động trong 30 phút gần nhất
    const isOnlineNow =
        isActive && (isSelf || isRecentlyOnline(profile?.last_login_at, 30));

    const joinedDateDisplay = formatVnDate(profile?.created_at, '—');
    const joinedDateTooltip = profile?.created_at
        ? formatVnDateTime(profile.created_at, '')
        : '';

    const lastLoginTooltip = profile?.last_login_at
        ? formatVnDateTime(profile.last_login_at, '')
        : '';
    const lastLoginDisplay = (() => {
        if (!profile?.last_login_at) {
            return isSelf ? 'Vừa xong' : '—';
        }
        if (isSelf) {
            return isRecentlyOnline(profile.last_login_at, 5)
                ? 'Vừa xong'
                : formatVnTimeDate(profile.last_login_at, '—');
        }
        return formatRelativeVnTime(profile.last_login_at, '—');
    })();

    const setCoverValue = (nextVal) => {
        onFormChange?.({ target: { name: 'cover_url', value: nextVal } });
    };

    const handleToggleCoverInput = () => {
        setShowCoverEditor((prev) => {
            const next = !prev;
            if (next) {
                setTimeout(() => coverInputRef.current?.focus(), 50);
            }
            return next;
        });
    };

    const handleCoverFileSelect = async (e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        setUploadingCover(true);
        try {
            const meta = await loadImageMetaFromFile(file);
            setCoverCropMeta(meta);
        } catch (err) {
            toast.error(toErrorMessage(err, 'Không thể đọc file ảnh bìa.'));
        } finally {
            setUploadingCover(false);
        }
    };

    const handleReframeCover = async () => {
        if (!previewCoverImage) return;
        setUploadingCover(true);
        try {
            const meta = await loadImageMetaFromUrl(previewCoverImage);
            setCoverCropMeta(meta);
        } catch (err) {
            toast.error(toErrorMessage(err, 'Không thể nạp ảnh bìa hiện tại để căn chỉnh.'));
        } finally {
            setUploadingCover(false);
        }
    };

    const handleConfirmCoverCrop = async ({ file, width, height }) => {
        setUploadingCover(true);
        try {
            const imageUrl = await uploadProfileCover(file);
            setCoverValue(imageUrl);
            setCoverCropMeta(null);
            toast.success(
                `Đã cắt & tải ảnh bìa chuẩn ${width}×${height}px. Bấm "Lưu thay đổi" để lưu hồ sơ!`,
            );
        } catch (err) {
            toast.error(toErrorMessage(err, 'Không thể tải ảnh bìa lên máy chủ.'));
            throw err;
        } finally {
            setUploadingCover(false);
        }
    };

    const displayName = activeData.full_name || profile?.email || 'Người dùng FACTS';
    const departmentText = activeData.department || 'Chưa cập nhật bộ phận';

    const handleCopy = async (key, text, label) => {
        if (!text) return;
        try {
            await navigator.clipboard.writeText(text);
            setCopiedKey(key);
            toast.success(`Đã sao chép ${label}!`);
            setTimeout(() => setCopiedKey(''), 1800);
        } catch {
            toast.error(`Không thể sao chép ${label}.`);
        }
    };

    const handleToggleAvatarInput = () => {
        setShowAvatarEditor((prev) => {
            const next = !prev;
            if (next) {
                setTimeout(() => avatarInputRef.current?.focus(), 50);
            }
            return next;
        });
    };

    const handleEditClick = () => {
        if (allowInlineEdit && onStartEdit) {
            onStartEdit();
        } else if (onEditRedirect) {
            onEditRedirect();
        }
    };

    return (
        <div className="min-h-[calc(100vh-64px)] bg-[#F5F6F8] py-7">
            <div className="mx-auto max-w-[1120px] px-4 sm:px-6">
                {showBackButton && (
                    <div className="mb-4">
                        <button
                            type="button"
                            onClick={() => navigate(-1)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 shadow-2xs transition hover:bg-slate-50 hover:text-[#1A1D20]"
                        >
                            <ArrowLeft className="h-3.5 w-3.5" /> Quay lại
                        </button>
                    </div>
                )}

                <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
                    {/* ====== CỘT TRÁI (~35% / 4 cols): Identity Card ====== */}
                    <aside className="overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white shadow-sm lg:col-span-4">
                        {/* Cover Banner: hỗ trợ ảnh tùy chỉnh (object-cover + dark tint) hoặc Preset Gradient */}
                        <div
                            className="relative h-28 w-full overflow-hidden"
                            style={{
                                background: previewCoverImage ? '#0f172a' : activeCoverGradient,
                            }}
                        >
                            {previewCoverImage ? (
                                <>
                                    <img
                                        src={previewCoverImage}
                                        alt="Cover banner"
                                        className="h-full w-full object-cover object-center"
                                    />
                                    <div
                                        className="pointer-events-none absolute inset-0"
                                        style={{ background: 'rgba(15, 23, 42, 0.22)' }}
                                    />
                                </>
                            ) : (
                                <div
                                    className="pointer-events-none absolute inset-0 opacity-20"
                                    style={{
                                        backgroundImage:
                                            'linear-gradient(rgba(255,255,255,0.28) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.28) 1px, transparent 1px)',
                                        backgroundSize: '20px 20px',
                                    }}
                                />
                            )}

                            {/* Nút Đổi ảnh bìa ở góc phải trên khi đang ở Edit Mode */}
                            {isEditing && allowInlineEdit && (
                                <button
                                    type="button"
                                    onClick={handleToggleCoverInput}
                                    className="absolute right-2.5 top-2.5 inline-flex items-center gap-1.5 rounded-lg bg-black/50 px-2.5 py-1.5 text-[11px] font-semibold text-white backdrop-blur-md transition hover:bg-black/65"
                                >
                                    <ImageIcon className="h-3.5 w-3.5" />
                                    Đổi ảnh bìa
                                </button>
                            )}
                        </div>

                        <div className="px-6 pb-6">
                            {/* Avatar tròn lớn nổi bật ở giữa */}
                            <div className="-mt-12 flex flex-col items-center text-center">
                                <div className="relative">
                                    <div className="flex h-24 w-24 items-center justify-center overflow-hidden rounded-full border-4 border-white bg-[#FDECEC] text-2xl font-extrabold text-[#C8102E] shadow-md">
                                        {previewAvatar ? (
                                            <img
                                                src={previewAvatar}
                                                alt={displayName}
                                                className="h-full w-full object-cover"
                                            />
                                        ) : (
                                            getInitials(displayName, profile?.email)
                                        )}
                                    </div>

                                    {/* Chấm trạng thái hoạt động (Xanh khi đang online / <30 phút, Xám khi ngoại tuyến) */}
                                    <span
                                        title={
                                            !isActive
                                                ? 'Tài khoản tạm khóa'
                                                : isOnlineNow
                                                  ? 'Đang trực tuyến'
                                                  : 'Ngoại tuyến'
                                        }
                                        className={`absolute bottom-1 right-1 h-4 w-4 rounded-full border-2 border-white ${
                                            isOnlineNow ? 'bg-emerald-500' : 'bg-slate-400'
                                        }`}
                                    />

                                    {/* Nút đổi URL Avatar khi ở Edit Mode */}
                                    {isEditing && allowInlineEdit && (
                                        <button
                                            type="button"
                                            onClick={handleToggleAvatarInput}
                                            title="Đổi URL ảnh đại diện"
                                            className="absolute -bottom-1 -left-1 flex h-8 w-8 items-center justify-center rounded-full border-2 border-white bg-[#1A1D20] text-white shadow transition hover:bg-[#C8102E]"
                                        >
                                            <Camera className="h-3.5 w-3.5" />
                                        </button>
                                    )}
                                </div>

                                {/* Bảng chỉnh sửa Ảnh bìa (URL + 5 Preset Themes + Đặt lại mặc định) */}
                                {isEditing && allowInlineEdit && showCoverEditor && (
                                    <div className="mt-3 w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-left">
                                        <div className="mb-1.5 flex items-center justify-between gap-2">
                                            <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                                                Ảnh bìa (URL hoặc mẫu màu)
                                            </label>
                                            {coverValue && (
                                                <button
                                                    type="button"
                                                    onClick={() => setCoverValue('')}
                                                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-[#C8102E]"
                                                >
                                                    <RotateCcw className="h-3 w-3" /> Đặt lại mặc định
                                                </button>
                                            )}
                                        </div>

                                        <div className="mb-2 flex flex-wrap items-center gap-1.5">
                                            <input
                                                ref={coverFileInputRef}
                                                type="file"
                                                accept="image/jpeg,image/png,image/webp,image/gif"
                                                onChange={handleCoverFileSelect}
                                                className="hidden"
                                            />
                                            <button
                                                type="button"
                                                disabled={uploadingCover}
                                                onClick={() => coverFileInputRef.current?.click()}
                                                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-slate-700 disabled:opacity-50"
                                            >
                                                <Upload className="h-3 w-3" />
                                                {uploadingCover ? 'Đang xử lý...' : 'Upload ảnh bìa'}
                                            </button>
                                            {previewCoverImage && (
                                                <button
                                                    type="button"
                                                    disabled={uploadingCover}
                                                    onClick={handleReframeCover}
                                                    className="inline-flex items-center gap-1 rounded-lg border border-[#C8102E]/30 bg-rose-50 px-2.5 py-1.5 text-[11px] font-semibold text-[#C8102E] transition hover:bg-rose-100 disabled:opacity-50"
                                                >
                                                    <Crop className="h-3 w-3" /> Căn chỉnh khung hình
                                                </button>
                                            )}
                                        </div>

                                        <input
                                            ref={coverInputRef}
                                            type="text"
                                            name="cover_url"
                                            value={coverValue.startsWith('preset:') ? '' : coverValue}
                                            onChange={onFormChange}
                                            placeholder="Hoặc dán URL ảnh bìa (https://...)"
                                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 outline-none focus:border-[#C8102E] focus:ring-2 focus:ring-[#FDECEC]"
                                        />

                                        <div className="mt-2.5">
                                            <div className="mb-1 text-[11px] font-medium text-slate-500">
                                                Chọn nhanh mẫu nền:
                                            </div>
                                            <div className="flex flex-wrap gap-1.5">
                                                {COVER_PRESETS.map((preset) => {
                                                    const selected =
                                                        coverValue === preset.id ||
                                                        (!coverValue && preset.id === COVER_PRESETS[0].id);
                                                    return (
                                                        <button
                                                            key={preset.id}
                                                            type="button"
                                                            onClick={() =>
                                                                setCoverValue(
                                                                    preset.id === COVER_PRESETS[0].id
                                                                        ? ''
                                                                        : preset.id,
                                                                )
                                                            }
                                                            title={preset.label}
                                                            className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-semibold transition ${
                                                                selected
                                                                    ? 'border-[#C8102E] bg-white text-[#1A1D20] ring-2 ring-[#FDECEC]'
                                                                    : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                                                            }`}
                                                        >
                                                            <span
                                                                className="h-3 w-3 rounded-full"
                                                                style={{ background: preset.swatch }}
                                                            />
                                                            {preset.label}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {/* Ô nhập URL ảnh đại diện (Live Preview ngay lập tức) */}
                                {isEditing && allowInlineEdit && showAvatarEditor && (
                                    <div className="mt-3 w-full text-left">
                                        <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                                            URL Ảnh đại diện (Live Preview)
                                        </label>
                                        <input
                                            ref={avatarInputRef}
                                            type="url"
                                            name="avatar_url"
                                            value={formData?.avatar_url || ''}
                                            onChange={onFormChange}
                                            placeholder="https://example.com/avatar.jpg"
                                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 outline-none focus:border-[#C8102E] focus:ring-2 focus:ring-[#FDECEC]"
                                        />
                                    </div>
                                )}

                                {/* Tên, mã nhân viên, bộ phận, badge vai trò */}
                                <h1 className="mt-3.5 mb-0 text-lg font-bold leading-snug text-[#1A1D20]">
                                    {displayName}
                                </h1>
                                <p className="mt-1 mb-0 text-xs font-medium text-slate-500">
                                    {departmentText} · LG Innotek Vietnam
                                </p>

                                <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                                    <span className="inline-flex items-center gap-1 rounded-full bg-[#FDECEC] px-3 py-1 text-xs font-bold text-[#C8102E]">
                                        <ShieldCheck className="h-3.5 w-3.5" /> {roleName}
                                    </span>

                                    {activeData.employee_code && (
                                        <button
                                            type="button"
                                            onClick={() =>
                                                handleCopy(
                                                    'emp',
                                                    activeData.employee_code,
                                                    'mã nhân viên',
                                                )
                                            }
                                            title="Click để sao chép mã nhân viên"
                                            className="inline-flex items-center gap-1 rounded-full border border-[#E5E7EB] bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 transition hover:border-[#C8102E]/40 hover:bg-[#FDECEC]/50"
                                        >
                                            <IdCard className="h-3.5 w-3.5 text-slate-400" />
                                            {activeData.employee_code}
                                            {copiedKey === 'emp' ? (
                                                <Check className="h-3 w-3 text-emerald-600" />
                                            ) : (
                                                <Copy className="h-3 w-3 text-slate-400" />
                                            )}
                                        </button>
                                    )}
                                </div>
                            </div>

                            {/* Thống kê đóng góp / phạm vi nhanh */}
                            <div className="mt-5 grid grid-cols-2 gap-2.5 border-t border-[#E5E7EB] pt-5">
                                <div className="rounded-xl bg-[#F5F6F8] p-3 text-center">
                                    <div className="text-lg font-extrabold text-[#1A1D20]">
                                        {grantedCount}/{permissions.length}
                                    </div>
                                    <div className="text-[11px] font-medium text-slate-500">
                                        Phân hệ được cấp
                                    </div>
                                </div>
                                <div className="rounded-xl bg-[#F5F6F8] p-3 text-center">
                                    <div
                                        className={`text-sm font-bold leading-7 ${
                                            isActive ? 'text-emerald-600' : 'text-slate-500'
                                        }`}
                                    >
                                        {isActive ? 'Active' : 'Inactive'}
                                    </div>
                                    <div className="text-[11px] font-medium text-slate-500">
                                        Trạng thái tài khoản
                                    </div>
                                </div>
                            </div>

                            <div className="mt-4 space-y-2 border-t border-[#E5E7EB] pt-4 text-xs text-slate-500">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="inline-flex items-center gap-1.5">
                                        <Calendar className="h-3.5 w-3.5 text-slate-400" />
                                        Ngày tham gia
                                    </span>
                                    <span
                                        className="font-semibold text-slate-700"
                                        title={joinedDateTooltip || undefined}
                                    >
                                        {joinedDateDisplay}
                                    </span>
                                </div>
                                <div className="flex items-center justify-between gap-2">
                                    <span className="inline-flex items-center gap-1.5">
                                        <Clock className="h-3.5 w-3.5 text-slate-400" />
                                        Đăng nhập gần nhất
                                    </span>
                                    <span
                                        className="font-semibold text-slate-700"
                                        title={lastLoginTooltip || undefined}
                                    >
                                        {lastLoginDisplay}
                                    </span>
                                </div>
                            </div>
                        </div>
                    </aside>

                    {/* ====== CỘT PHẢI (~65% / 8 cols): Thông tin chi tiết & Quyền hạn ====== */}
                    <section className="space-y-6 lg:col-span-8">
                        <form
                            onSubmit={(e) => {
                                e.preventDefault();
                                if (onSaveEdit) onSaveEdit(e);
                            }}
                            className="overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white shadow-sm"
                        >
                            {/* Header thẻ thông tin + Nút hành động gọn ở góc phải */}
                            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E7EB] px-6 py-4">
                                <div>
                                    <h2 className="m-0 text-base font-bold text-[#1A1D20]">
                                        Thông tin hồ sơ
                                    </h2>
                                    <p className="mt-0.5 mb-0 text-xs text-slate-500">
                                        {isEditing
                                            ? 'Cập nhật thông tin cá nhân và bấm Lưu thay đổi.'
                                            : isSelf
                                              ? 'Thông tin định danh và liên hệ của tài khoản trên hệ thống FACTS.'
                                              : 'Thông tin hồ sơ nhân sự nội bộ trên hệ thống FACTS.'}
                                    </p>
                                </div>

                                <div className="flex items-center gap-2">
                                    {isEditing && allowInlineEdit ? (
                                        <>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setShowAvatarEditor(false);
                                                    setShowCoverEditor(false);
                                                    onCancelEdit?.();
                                                }}
                                                disabled={saving}
                                                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3.5 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 disabled:opacity-50"
                                            >
                                                <X className="h-3.5 w-3.5" /> Hủy
                                            </button>
                                            <button
                                                type="submit"
                                                disabled={saving}
                                                className="inline-flex items-center gap-1.5 rounded-lg bg-[#C8102E] px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#a10d25] disabled:opacity-60"
                                            >
                                                {saving ? (
                                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                                ) : (
                                                    <Save className="h-3.5 w-3.5" />
                                                )}
                                                {saving ? 'Đang lưu...' : 'Lưu thay đổi'}
                                            </button>
                                        </>
                                    ) : canEdit ? (
                                        <button
                                            type="button"
                                            onClick={handleEditClick}
                                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#C8102E] px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#a10d25]"
                                        >
                                            <Pencil className="h-3.5 w-3.5" /> Chỉnh sửa
                                        </button>
                                    ) : (
                                        <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-500">
                                            <Lock className="h-3.5 w-3.5" /> Chỉ xem
                                        </span>
                                    )}
                                </div>
                            </div>

                            {/* Lưới thông tin 2 cột con cân đối (View & Edit cùng chiều cao ô -> không giật) */}
                            <div className="grid grid-cols-1 gap-5 p-6 md:grid-cols-2">
                                {/* 1. Họ và tên */}
                                <div>
                                    <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500">
                                        Họ và tên
                                    </label>
                                    {isEditing && allowInlineEdit ? (
                                        <input
                                            type="text"
                                            name="full_name"
                                            value={formData?.full_name || ''}
                                            onChange={onFormChange}
                                            placeholder="Nhập họ và tên..."
                                            required
                                            className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-medium text-[#1A1D20] outline-none transition focus:border-[#C8102E] focus:ring-2 focus:ring-[#FDECEC]"
                                        />
                                    ) : (
                                        <div className="flex h-10 items-center rounded-xl border border-slate-100 bg-[#F5F6F8] px-3.5 text-sm font-semibold text-[#1A1D20]">
                                            <span className="truncate">
                                                {profile?.full_name || 'Chưa cập nhật'}
                                            </span>
                                        </div>
                                    )}
                                </div>

                                {/* 2. Mã nhân viên */}
                                <div>
                                    <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500">
                                        Mã nhân viên
                                    </label>
                                    {isEditing && allowInlineEdit ? (
                                        <input
                                            type="text"
                                            name="employee_code"
                                            value={formData?.employee_code || ''}
                                            onChange={onFormChange}
                                            placeholder="VD: VH50534, KR50534"
                                            maxLength={12}
                                            className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-medium uppercase text-[#1A1D20] outline-none transition focus:border-[#C8102E] focus:ring-2 focus:ring-[#FDECEC]"
                                        />
                                    ) : (
                                        <div className="flex h-10 items-center justify-between rounded-xl border border-slate-100 bg-[#F5F6F8] px-3.5 text-sm font-semibold text-[#1A1D20]">
                                            <span>{profile?.employee_code || 'Chưa cập nhật'}</span>
                                            {profile?.employee_code && (
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        handleCopy(
                                                            'emp-field',
                                                            profile.employee_code,
                                                            'mã nhân viên',
                                                        )
                                                    }
                                                    className="rounded p-1 text-slate-400 transition hover:bg-white hover:text-[#C8102E]"
                                                    title="Sao chép"
                                                >
                                                    {copiedKey === 'emp-field' ? (
                                                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                                                    ) : (
                                                        <Copy className="h-3.5 w-3.5" />
                                                    )}
                                                </button>
                                            )}
                                        </div>
                                    )}
                                </div>

                                {/* 3. Bộ phận / Phòng ban */}
                                <div>
                                    <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500">
                                        Bộ phận / Phòng ban
                                    </label>
                                    {isEditing && allowInlineEdit ? (
                                        <input
                                            type="text"
                                            name="department"
                                            value={formData?.department || ''}
                                            onChange={onFormChange}
                                            placeholder="VD: IT, Camera PE, R&D..."
                                            className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-medium text-[#1A1D20] outline-none transition focus:border-[#C8102E] focus:ring-2 focus:ring-[#FDECEC]"
                                        />
                                    ) : (
                                        <div className="flex h-10 items-center gap-2 rounded-xl border border-slate-100 bg-[#F5F6F8] px-3.5 text-sm font-semibold text-[#1A1D20]">
                                            <Building2 className="h-4 w-4 shrink-0 text-slate-400" />
                                            <span className="truncate">
                                                {profile?.department || 'Chưa cập nhật'}
                                            </span>
                                        </div>
                                    )}
                                </div>

                                {/* 4. Vai trò hệ thống (chỉ đọc — do Admin cấp) */}
                                <div>
                                    <div className="mb-1.5 flex items-center justify-between gap-2">
                                        <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                                            Vai trò hệ thống
                                        </label>
                                        <span className="text-[11px] text-slate-400">
                                            Vai trò do Admin cấp
                                        </span>
                                    </div>
                                    <div className="flex h-10 items-center justify-between rounded-xl border border-rose-100 bg-[#FDECEC]/60 px-3.5 text-sm font-bold text-[#C8102E]">
                                        <span className="inline-flex items-center gap-1.5">
                                            <ShieldCheck className="h-4 w-4" />
                                            {roleName}
                                        </span>
                                        <Lock className="h-3.5 w-3.5 text-[#C8102E]/60" />
                                    </div>
                                </div>

                                {/* 5. Email công ty */}
                                <div>
                                    <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500">
                                        Email công ty
                                    </label>
                                    <div className="flex h-10 items-center justify-between gap-2 rounded-xl border border-slate-100 bg-[#F5F6F8] px-3.5 text-sm">
                                        <span className="inline-flex min-w-0 items-center gap-2 font-medium text-slate-700">
                                            <Mail className="h-4 w-4 shrink-0 text-slate-400" />
                                            <span className="truncate">
                                                {profile?.email || 'Chưa cập nhật'}
                                            </span>
                                        </span>
                                        {profile?.email && (
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    handleCopy('email', profile.email, 'email')
                                                }
                                                className="shrink-0 rounded p-1 text-slate-400 transition hover:bg-white hover:text-[#C8102E]"
                                                title="Sao chép email"
                                            >
                                                {copiedKey === 'email' ? (
                                                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                                                ) : (
                                                    <Copy className="h-3.5 w-3.5" />
                                                )}
                                            </button>
                                        )}
                                    </div>
                                </div>

                                {/* 6. URL Ảnh đại diện (khi đang Edit) hoặc ID tài khoản (khi View) */}
                                <div>
                                    <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500">
                                        {isEditing && allowInlineEdit
                                            ? 'Link ảnh đại diện (URL)'
                                            : 'Mã định danh hệ thống'}
                                    </label>
                                    {isEditing && allowInlineEdit ? (
                                        <input
                                            type="url"
                                            name="avatar_url"
                                            value={formData?.avatar_url || ''}
                                            onChange={onFormChange}
                                            placeholder="https://example.com/avatar.jpg"
                                            className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-medium text-[#1A1D20] outline-none transition focus:border-[#C8102E] focus:ring-2 focus:ring-[#FDECEC]"
                                        />
                                    ) : (
                                        <div className="flex h-10 items-center rounded-xl border border-slate-100 bg-[#F5F6F8] px-3.5 text-sm font-semibold text-slate-700">
                                            FACTS User #{profile?.user_id || '—'}
                                        </div>
                                    )}
                                </div>
                            </div>
                        </form>

                        {/* Khối Quyền hạn truy cập (Module Permissions) */}
                        <div className="overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white p-6 shadow-sm">
                            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                                <div>
                                    <h3 className="m-0 text-base font-bold text-[#1A1D20]">
                                        Quyền hạn truy cập phân hệ
                                    </h3>
                                    <p className="mt-0.5 mb-0 text-xs text-slate-500">
                                        Các phân hệ FACTS được cấp quyền dựa trên vai trò <b>{roleName}</b>.
                                    </p>
                                </div>
                                {isSelf && (
                                    <Link
                                        to="/request-role"
                                        className="rounded-lg border border-rose-200 bg-[#FDECEC]/70 px-3 py-1.5 text-xs font-semibold text-[#C8102E] no-underline transition hover:bg-[#FDECEC]"
                                    >
                                        Xin cấp / đổi quyền →
                                    </Link>
                                )}
                            </div>

                            <div className="flex flex-wrap gap-2.5">
                                {permissions.map((perm) => {
                                    const Icon = perm.icon;
                                    return (
                                        <span
                                            key={perm.key}
                                            className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold ${
                                                perm.granted
                                                    ? 'border-emerald-200 bg-emerald-50/70 text-emerald-800'
                                                    : 'border-slate-200 bg-slate-50 text-slate-400 line-through'
                                            }`}
                                        >
                                            <Icon
                                                className={`h-3.5 w-3.5 shrink-0 ${
                                                    perm.granted ? 'text-emerald-600' : 'text-slate-300'
                                                }`}
                                            />
                                            {perm.label}
                                            {perm.granted && (
                                                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                                            )}
                                        </span>
                                    );
                                })}
                            </div>
                        </div>
                    </section>
                </div>
            </div>

            {coverCropMeta && (
                <BannerImageCropModal
                    imageMeta={coverCropMeta}
                    aspectRatio={PROFILE_COVER_ASPECT_RATIO}
                    aspectLabel="3:1"
                    title="Căn chỉnh khung hình Ảnh bìa trang cá nhân"
                    exportOptions={{
                        minWidth: 1440,
                        nativeMinWidth: 1440,
                        maxWidth: 1920,
                        quality: 0.92,
                        filePrefix: 'cover',
                    }}
                    previewOverlay={{ mode: 'profile-cover' }}
                    onCancel={() => setCoverCropMeta(null)}
                    onConfirm={handleConfirmCoverCrop}
                />
            )}
        </div>
    );
}
