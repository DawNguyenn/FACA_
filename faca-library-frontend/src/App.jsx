import { lazy, Suspense } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import Header from './components/layout/Header';
import Footer from './components/layout/Footer';
import ToastProvider from './components/common/ToastProvider';
import ErrorBoundary from './components/common/ErrorBoundary';
import ScrollToTop from './components/common/ScrollToTop';
import BackToTopButton from './components/common/BackToTopButton';
import CommandPalette from './components/common/CommandPalette';
import FactsAssistantWidget from './components/common/FactsAssistantWidget';
import AuthProvider from './context/AuthContext';
import { useAuth } from './hooks/useAuth';
import { isAdmin, canApproveMaterialRequest, canEditWarehouse } from './services/authUtils';

// Route-level Code Splitting (React.lazy) giam kich thuoc bundle tai lan dau
const Login = lazy(() => import('./pages/auth/Login'));
const Register = lazy(() => import('./pages/auth/Register'));
const ForgotPassword = lazy(() => import('./pages/auth/ForgotPassword'));
const ResetPassword = lazy(() => import('./pages/auth/ResetPassword'));
const MyWorkspace = lazy(() => import('./pages/MyWorkspace'));
const Analytics = lazy(() => import('./pages/Analytics'));
const SampleProfile = lazy(() => import('./pages/SampleProfile'));
const ImportLots = lazy(() => import('./pages/ImportLots'));
const Home = lazy(() => import('./pages/Home'));
const AdminDashboard = lazy(() => import('./pages/admin/AdminDashboard'));
const AdminRoleRequests = lazy(() => import('./pages/admin/AdminRoleRequestsPage'));
const AdminBannerManagement = lazy(() => import('./pages/admin/AdminBannerManagement'));
const AdminAnnouncementsPage = lazy(() => import('./pages/admin/AdminAnnouncementsPage'));
const ProfilePage = lazy(() => import('./pages/Profile'));
const UserProfilePage = lazy(() => import('./pages/UserProfilePage'));
const ErrorReportsPage = lazy(() => import('./pages/ErrorReportsPage'));
const RoleRequestPage = lazy(() => import('./pages/RoleRequestPage'));
const WarehouseExcelViewer = lazy(() => import('./pages/WarehouseExcelViewer'));
const WarehouseEditPage = lazy(() => import('./pages/WarehouseEditPage'));
const LabView = lazy(() => import('./pages/LabView'));
const LabManagement = lazy(() => import('./pages/LabManagement'));
const LabPickingManager = lazy(() => import('./pages/LabPickingManager'));
const LeftoverView = lazy(() => import('./pages/LeftoverView'));
const LeftoverManagement = lazy(() => import('./pages/LeftoverManagement'));
const InventoryLotsPage = lazy(() => import('./pages/InventoryLotsPage'));
const AuditLogPage = lazy(() => import('./pages/AuditLogPage'));
const SlideSearchPage = lazy(() => import('./pages/SlideSearchPage'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'));
const LabInboundOrderForm = lazy(() => import('./components/warehouse/LabInboundOrderForm'));
const MaterialIssuanceForm = lazy(() => import('./components/warehouse/MaterialIssuanceForm'));
const NpiRequestHistoryPage = lazy(() => import('./components/warehouse/NpiRequestHistoryPage'));
const PickingRequestForm = lazy(() => import('./components/warehouse/PickingRequestForm'));
const InventoryTransactionsPage = lazy(() => import('./components/warehouse/InventoryTransactionsPage'));
const NpiPmConfirmPage = lazy(() => import('./pages/NpiPmConfirmPage'));
const NpiWarehouseConfirmPage = lazy(() => import('./pages/NpiWarehouseConfirmPage'));
const MbomManagement = lazy(() => import('./pages/MbomManagement'));
const HelpCenterPage = lazy(() => import('./pages/HelpCenterPage'));

// Fallback loading gon nhe khi chuyen trang lazy
const PageLoader = () => (
    <div className="flex min-h-[60vh] items-center justify-center">
        <div className="flex flex-col items-center gap-3">
            <div className="h-9 w-9 animate-spin rounded-full border-3 border-slate-200 border-t-[#17375E]" />
            <span className="text-xs font-medium text-slate-500">Đang tải trang...</span>
        </div>
    </div>
);

// Component layout chứa Header, Nội dung chính và Footer
const MainLayout = ({ children }) => {
    return (
        <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh' }}>
            <Header />
            <main style={{ flex: 1, backgroundColor: '#f4f6f9' }}>
                {children}
            </main>
            <Footer />
        </div>
    );
};

// Component bảo vệ Route (Bắt buộc phải đăng nhập)
const ProtectedRoute = ({ children }) => {
    const token = localStorage.getItem('token');
    if (!token) {
        return <Navigate to="/login" replace />;
    }
    return children;
};

// Component bảo vệ Route dành cho Admin (Bắt buộc đăng nhập + có quyền Admin)
const AdminRoute = ({ children }) => {
    const token = localStorage.getItem('token');
    if (!token) {
        return <Navigate to="/login" replace />;
    }
    if (!isAdmin()) {
        return <Navigate to="/" replace />;
    }
    return children;
};

// Component bảo vệ Route "Duyệt phiếu NPI - PM" (chỉ Admin & PM được phép)
const PmApprovalRoute = ({ children, redirectTo = '/warehouse' }) => {
    const token = localStorage.getItem('token');
    if (!token) {
        return <Navigate to="/login" replace />;
    }
    if (!canApproveMaterialRequest()) {
        return <Navigate to={redirectTo} replace />;
    }
    return children;
};

// Component bảo vệ Route "Edit Warehouse" (chỉ Admin & WareHouse được phép)
const WarehouseEditRoute = ({ children, redirectTo = '/warehouse' }) => {
    const token = localStorage.getItem('token');
    if (!token) {
        return <Navigate to="/login" replace />;
    }
    if (!canEditWarehouse()) {
        return <Navigate to={redirectTo} replace />;
    }
    return children;
};

const AUTH_PATHS = ['/login', '/register', '/forgot-password', '/reset-password'];

// Chỉ hiển thị Trợ lý FACTS sau khi đăng nhập (ẩn ở các màn hình Auth) và giữ nguyên phiên chat khi chuyển trang SPA
const AuthenticatedAssistant = () => {
    const { user } = useAuth();
    const location = useLocation();
    const hasToken = Boolean(localStorage.getItem('token'));
    if ((!user && !hasToken) || AUTH_PATHS.includes(location.pathname)) {
        return null;
    }
    return <FactsAssistantWidget />;
};

function App() {
    return (
        <ErrorBoundary>
        <ToastProvider>
        <AuthProvider>
        <Router>
            <ScrollToTop />
            <BackToTopButton />
            <CommandPalette />
            <AuthenticatedAssistant />
            <Suspense fallback={<PageLoader />}>
            <Routes>
                {/* Route Đăng nhập & Đăng ký (Không chứa Header / Footer) */}
                <Route path="/work" element={<ProtectedRoute><MainLayout><MyWorkspace /></MainLayout></ProtectedRoute>} />
                <Route path="/analytics" element={<ProtectedRoute><MainLayout><Analytics /></MainLayout></ProtectedRoute>} />
                <Route path="/samples" element={<ProtectedRoute><MainLayout><SampleProfile /></MainLayout></ProtectedRoute>} />
                <Route path="/warehouse/import-lots" element={<WarehouseEditRoute><MainLayout><ImportLots /></MainLayout></WarehouseEditRoute>} />
                <Route path="/login" element={<Login />} />
                <Route path="/register" element={<Register />} />

                {/* Route Quên mật khẩu & Đặt lại mật khẩu */}
                <Route path="/forgot-password" element={<ForgotPassword />} />
                <Route path="/reset-password" element={<ResetPassword />} />

                {/* Route Trang chủ */}
                <Route 
                    path="/" 
                    element={
                        <ProtectedRoute>
                            <MainLayout>
                                <Home />
                            </MainLayout>
                        </ProtectedRoute>
                    } 
                />

                {/* Admin: User Dashboard */}
                <Route
                    path="/admin"
                    element={
                        <AdminRoute>
                            <MainLayout>
                                <AdminDashboard />
                            </MainLayout>
                        </AdminRoute>
                    }
                />

                {/* Admin: Quản lý người dùng */}
                <Route
                    path="/admin/users"
                    element={
                        <AdminRoute>
                            <MainLayout>
                                <AdminDashboard />
                            </MainLayout>
                        </AdminRoute>
                    }
                />

                {/* Admin: Quản lý yêu cầu cấp quyền */}
                <Route
                    path="/admin/role-requests"
                    element={
                        <AdminRoute>
                            <MainLayout>
                                <AdminRoleRequests />
                            </MainLayout>
                        </AdminRoute>
                    }
                />

                {/* Admin: Quản lý Hero Banner Trang chủ */}
                <Route
                    path="/admin/banners"
                    element={
                        <AdminRoute>
                            <MainLayout>
                                <AdminBannerManagement />
                            </MainLayout>
                        </AdminRoute>
                    }
                />

                {/* Admin: Quản lý Thông báo nội bộ Trang chủ */}
                <Route
                    path="/admin/announcements"
                    element={
                        <AdminRoute>
                            <MainLayout>
                                <AdminAnnouncementsPage />
                            </MainLayout>
                        </AdminRoute>
                    }
                />

                {/* Trang cá nhân (Profile) */}
                <Route
                    path="/profile"
                    element={
                        <ProtectedRoute>
                            <MainLayout>
                                <ProfilePage />
                            </MainLayout>
                        </ProtectedRoute>
                    }
                />

                {/* Trang Hồ sơ người dùng theo userId (từ Tìm kiếm Người dùng) */}
                <Route
                    path="/users/:userId"
                    element={
                        <ProtectedRoute>
                            <MainLayout>
                                <UserProfilePage />
                            </MainLayout>
                        </ProtectedRoute>
                    }
                />
                <Route
                    path="/profile/:userId"
                    element={
                        <ProtectedRoute>
                            <MainLayout>
                                <UserProfilePage />
                            </MainLayout>
                        </ProtectedRoute>
                    }
                />

                {/* Quản lý Lỗi: thư viện báo cáo PowerPoint */}
                <Route
                    path="/issues/reports"
                    element={
                        <ProtectedRoute>
                            <MainLayout>
                                <ErrorReportsPage />
                            </MainLayout>
                        </ProtectedRoute>
                    }
                />

                {/* Xin cấp quyền / Đổi vai trò */}
                <Route
                    path="/request-role"
                    element={
                        <ProtectedRoute>
                            <MainLayout>
                                <RoleRequestPage />
                            </MainLayout>
                        </ProtectedRoute>
                    }
                />

                {/* Kho dữ liệu Excel */}
                <Route
                    path="/warehouse"
                    element={
                        <ProtectedRoute>
                            <MainLayout>
                                <WarehouseExcelViewer />
                            </MainLayout>
                        </ProtectedRoute>
                    }
                />

                {/* PHIẾU NHẬP KHO (chỉ Admin & Warehouse) */}
                <Route
                    path="/warehouse/inbound"
                    element={
                        <WarehouseEditRoute>
                            <MainLayout>
                                <LabInboundOrderForm />
                            </MainLayout>
                        </WarehouseEditRoute>
                    }
                />

                {/* PHIẾU Yêu cầu cấp liệu (tất cả user đã đăng nhập) */}
                <Route
                    path="/warehouse/material-issuance"
                    element={
                        <ProtectedRoute>
                            <MainLayout>
                                <MaterialIssuanceForm />
                            </MainLayout>
                        </ProtectedRoute>
                    }
                />
                {/* Quản lý MBOM (Kho & Vật tư) */}
                <Route
                    path="/mbom-management"
                    element={
                        <ProtectedRoute>
                            <MainLayout>
                                <MbomManagement />
                            </MainLayout>
                        </ProtectedRoute>
                    }
                />

                {/* Duyệt phiếu NPI - R&D PM (chỉ Admin & PM) */}
                <Route
                    path="/npi/pm-confirm"
                    element={
                        <PmApprovalRoute>
                            <MainLayout>
                                <NpiPmConfirmPage />
                            </MainLayout>
                        </PmApprovalRoute>
                    }
                />

                {/* Xác nhận xuất kho NPI - R&D Warehouse Staff (chỉ Admin & WareHouse) */}
                <Route
                    path="/npi/warehouse-confirm"
                    element={
                        <WarehouseEditRoute>
                            <MainLayout>
                                <NpiWarehouseConfirmPage />
                            </MainLayout>
                        </WarehouseEditRoute>
                    }
                />

                {/* LỊCH SỬ CẤP LIỆU NPI (mọi user đã đăng nhập; Backend tự lọc theo chính chủ với Engineer/User) */}
                <Route
                    path="/warehouse/stocktake"
                    element={
                        <ProtectedRoute>
                            <MainLayout>
                                <NpiRequestHistoryPage />
                            </MainLayout>
                        </ProtectedRoute>
                    }
                />

                {/* TẠO YÊU CẦU NHẶT MẪU / Yêu cầu cấp liệu LAB */}
                <Route
                    path="/warehouse/picking-request"
                    element={
                        <ProtectedRoute>
                            <MainLayout>
                                <PickingRequestForm />
                            </MainLayout>
                        </ProtectedRoute>
                    }
                />
                <Route
                    path="/picking-request"
                    element={
                        <ProtectedRoute>
                            <MainLayout>
                                <PickingRequestForm />
                            </MainLayout>
                        </ProtectedRoute>
                    }
                />

                {/* QUẢN LÝ NHẶT MẪU & CẤP HÀNG LAB */}
                <Route
                    path="/lab-picking-manager"
                    element={
                        <WarehouseEditRoute redirectTo="/lab-view">
                            <MainLayout>
                                <LabPickingManager />
                            </MainLayout>
                        </WarehouseEditRoute>
                    }
                />

                {/* LỊCH SỬ BIẾN ĐỘNG / GIAO DỊCH KHO */}
                <Route
                    path="/warehouse/transactions"
                    element={
                        <ProtectedRoute>
                            <MainLayout>
                                <InventoryTransactionsPage />
                            </MainLayout>
                        </ProtectedRoute>
                    }
                />
                <Route
                    path="/warehouse/inventory-transactions"
                    element={
                        <ProtectedRoute>
                            <MainLayout>
                                <InventoryTransactionsPage />
                            </MainLayout>
                        </ProtectedRoute>
                    }
                />

                {/* Edit Warehouse */}
                <Route
                    path="/warehouse/edit"
                    element={
                        <WarehouseEditRoute>
                            <MainLayout>
                                <WarehouseEditPage />
                            </MainLayout>
                        </WarehouseEditRoute>
                    }
                />

                {/* Dữ liệu Lab */}
                <Route
                    path="/lab-view"
                    element={
                        <ProtectedRoute>
                            <MainLayout>
                                <LabView />
                            </MainLayout>
                        </ProtectedRoute>
                    }
                />

                {/* Chỉnh sửa dữ liệu Lab */}
                <Route
                    path="/lab-management"
                    element={
                        <WarehouseEditRoute redirectTo="/lab-view">
                            <MainLayout>
                                <LabManagement />
                            </MainLayout>
                        </WarehouseEditRoute>
                    }
                />

                {/* Leftover Y26-Y27 */}
                <Route
                    path="/leftover-view"
                    element={
                        <ProtectedRoute>
                            <MainLayout>
                                <LeftoverView />
                            </MainLayout>
                        </ProtectedRoute>
                    }
                />

                {/* Chỉnh sửa Leftover Y26-Y27 */}
                <Route
                    path="/leftover-management"
                    element={
                        <WarehouseEditRoute redirectTo="/leftover-view">
                            <MainLayout>
                                <LeftoverManagement />
                            </MainLayout>
                        </WarehouseEditRoute>
                    }
                />

                {/* TẠO YÊU CẦU NHẶT MẪU LEFTOVER */}
                <Route
                    path="/leftover/picking-request"
                    element={
                        <ProtectedRoute>
                            <MainLayout>
                                <PickingRequestForm moduleType="LEFTOVER" />
                            </MainLayout>
                        </ProtectedRoute>
                    }
                />

                {/* NHẬP / TRẢ MẪU LEFTOVER (chỉ Admin & WareHouse) */}
                <Route
                    path="/leftover/inbound"
                    element={
                        <WarehouseEditRoute redirectTo="/leftover-view">
                            <MainLayout>
                                <LabInboundOrderForm moduleType="LEFTOVER" />
                            </MainLayout>
                        </WarehouseEditRoute>
                    }
                />

                {/* QUẢN LÝ NHẶT HÀNG LEFTOVER (chỉ Admin & WareHouse) */}
                <Route
                    path="/leftover-picking-manager"
                    element={
                        <WarehouseEditRoute redirectTo="/leftover-view">
                            <MainLayout>
                                <LabPickingManager moduleType="LEFTOVER" />
                            </MainLayout>
                        </WarehouseEditRoute>
                    }
                />

                {/* LỊCH SỬ XUẤT NHẬP LEFTOVER */}
                <Route
                    path="/leftover/transactions"
                    element={
                        <ProtectedRoute>
                            <MainLayout>
                                <InventoryTransactionsPage moduleType="LEFTOVER" />
                            </MainLayout>
                        </ProtectedRoute>
                    }
                />

                {/* Inventory Lots */}
                <Route
                    path="/warehouse/inventory-lots"
                    element={
                        <ProtectedRoute>
                            <MainLayout>
                                <InventoryLotsPage />
                            </MainLayout>
                        </ProtectedRoute>
                    }
                />

                {/* Nhật ký & Lịch sử chỉnh sửa dữ liệu kho */}
                <Route
                    path="/warehouse/audit"
                    element={
                        <ProtectedRoute>
                            <MainLayout>
                                <AuditLogPage />
                            </MainLayout>
                        </ProtectedRoute>
                    }
                />

                {/* Tìm kiếm nội dung từng slide PowerPoint */}
                <Route
                    path="/search"
                    element={
                        <ProtectedRoute>
                            <MainLayout>
                                <SlideSearchPage />
                            </MainLayout>
                        </ProtectedRoute>
                    }
                />

                {/* Trung tâm Trợ giúp / Hướng dẫn sử dụng FACTS */}
                <Route
                    path="/help"
                    element={
                        <ProtectedRoute>
                            <MainLayout>
                                <HelpCenterPage />
                            </MainLayout>
                        </ProtectedRoute>
                    }
                />

                {/* Trang 404 cho mọi URL không tồn tại */}
                <Route
                    path="*"
                    element={
                        <ProtectedRoute>
                            <MainLayout>
                                <NotFoundPage />
                            </MainLayout>
                        </ProtectedRoute>
                    }
                />
            </Routes>
            </Suspense>
        </Router>
        </AuthProvider>
        </ToastProvider>
        </ErrorBoundary>
    );
}

export default App;