import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Home as HomeIcon, UserX } from 'lucide-react';
import EnterpriseProfileView, {
    EnterpriseProfileSkeleton,
} from '../../components/profile/EnterpriseProfileView';
import { getUserById } from '../../services/userService';
import { useAuth } from '../../hooks/useAuth';

export default function UserProfilePage() {
    const { userId } = useParams();
    const navigate = useNavigate();
    const { user: currentUser, isAdmin } = useAuth();

    const idNum = Number(userId);
    const isValidId = Boolean(userId && Number.isInteger(idNum) && idNum > 0);

    const [fetchState, setFetchState] = useState({
        fetchedId: null,
        profile: null,
        notFound: false,
    });

    useEffect(() => {
        if (!isValidId) return undefined;
        let active = true;

        getUserById(idNum)
            .then((data) => {
                if (!active) return;
                setFetchState({
                    fetchedId: idNum,
                    profile: data || null,
                    notFound: !data,
                });
            })
            .catch(() => {
                if (!active) return;
                setFetchState({
                    fetchedId: idNum,
                    profile: null,
                    notFound: true,
                });
            });

        return () => {
            active = false;
        };
    }, [idNum, isValidId]);

    const loading = isValidId && fetchState.fetchedId !== idNum;
    const profile = isValidId && fetchState.fetchedId === idNum ? fetchState.profile : null;
    const notFound = !isValidId || (fetchState.fetchedId === idNum && fetchState.notFound);

    if (loading) {
        return <EnterpriseProfileSkeleton />;
    }

    if (notFound || !profile) {
        return (
            <div className="min-h-[calc(100vh-64px)] bg-[#F5F6F8] py-10">
                <div className="mx-auto max-w-[1120px] px-4 sm:px-6">
                    <div className="rounded-2xl border border-[#E5E7EB] bg-white px-6 py-14 text-center shadow-sm">
                        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-[#FDECEC] text-[#C8102E]">
                            <UserX className="h-8 w-8" />
                        </div>
                        <h2 className="mt-4 mb-1 text-xl font-bold text-[#1A1D20]">
                            Không tìm thấy thông tin người dùng
                        </h2>
                        <p className="mx-auto mb-6 max-w-md text-sm text-slate-500">
                            Hồ sơ người dùng với mã định danh{' '}
                            <code className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-700">
                                #{userId}
                            </code>{' '}
                            không tồn tại hoặc đã bị xóa khỏi hệ thống.
                        </p>
                        <div className="flex flex-wrap items-center justify-center gap-3">
                            <button
                                type="button"
                                onClick={() => navigate(-1)}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
                            >
                                <ArrowLeft className="h-4 w-4" /> Quay lại
                            </button>
                            <Link
                                to="/"
                                className="inline-flex items-center gap-1.5 rounded-lg bg-[#C8102E] px-4 py-2 text-sm font-semibold text-white no-underline transition hover:bg-[#a10d25]"
                            >
                                <HomeIcon className="h-4 w-4" /> Về Trang chủ
                            </Link>
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    const isSelf =
        currentUser && Number(profile.user_id) === Number(currentUser.user_id);
    const canEdit = Boolean(isSelf || isAdmin);

    return (
        <EnterpriseProfileView
            profile={profile}
            isSelf={isSelf}
            canEdit={canEdit}
            allowInlineEdit={false}
            showBackButton
            onEditRedirect={() => navigate(isSelf ? '/profile' : '/admin/users')}
        />
    );
}
