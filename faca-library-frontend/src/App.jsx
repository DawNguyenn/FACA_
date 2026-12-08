import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import Login from './pages/auth/Login';
import Register from './pages/auth/Register';
import ForgotPassword from './pages/auth/ForgotPassword';
import ResetPassword from './pages/auth/ResetPassword';
import Home from './pages/Home';
import AdminDashboard from './pages/admin/AdminDashboard';
import AdminRoleRequests from './pages/admin/AdminRoleRequestsPage';
import ProfilePage from './pages/Profile';
import ErrorReportsPage from './pages/ErrorReportsPage';
import RoleRequestPage from './pages/RoleRequestPage';
import WarehouseExcelViewer from './pages/WarehouseExcelViewer';
import WarehouseEditPage from './pages/WarehouseEditPage';
import LabView from './pages/LabView';
import LabManagement from './pages/LabManagement';
import LabPickingManager from './pages/LabPickingManager';
import LeftoverView from './pages/LeftoverView';
import LeftoverManagement from './pages/LeftoverManagement';
import InventoryLotsPage from './pages/InventoryLotsPage';
import AuditLogPage from './pages/AuditLogPage';
import SlideSearchPage from './pages/SlideSearchPage';
import Header from './components/layout/Header';
import Footer from './components/layout/Footer';
import ToastProvider from './components/common/ToastProvider';
import ErrorBoundary from './components/common/ErrorBoundary';
import NotFoundPage from './pages/NotFoundPage';
import LabInboundOrderForm from './components/warehouse/LabInboundOrderForm';
import MaterialIssuanceForm from './components/warehouse/MaterialIssuanceForm';
import NpiRequestHistoryPage from './components/warehouse/NpiRequestHistoryPage';
import PickingRequestForm from './components/warehouse/PickingRequestForm';
import InventoryTransactionsPage from './components/warehouse/InventoryTransactionsPage';
import NpiPmConfirmPage from './pages/NpiPmConfirmPage';
import NpiWarehouseConfirmPage from './pages/NpiWarehouseConfirmPage';
import MbomManagement from './pages/MbomManagement';
import { isAdmin, canEditWarehouse } from './services/authUtils';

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

// Component bảo vệ Route "Edit Warehouse" (chỉ Admin & Warehouse được phép)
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

function App() {
    return (
        <ErrorBoundary>
        <ToastProvider>
        <Router>
            <Routes>
                {/* Route Đăng nhập & Đăng ký (Không chứa Header / Footer) */}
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

                {/* Duyệt phiếu NPI - R&D PM */}
                <Route
                    path="/npi/pm-confirm"
                    element={
                        <ProtectedRoute>
                            <MainLayout>
                                <NpiPmConfirmPage />
                            </MainLayout>
                        </ProtectedRoute>
                    }
                />

                {/* Xác nhận xuất kho NPI - R&D Warehouse Staff */}
                <Route
                    path="/npi/warehouse-confirm"
                    element={
                        <ProtectedRoute>
                            <MainLayout>
                                <NpiWarehouseConfirmPage />
                            </MainLayout>
                        </ProtectedRoute>
                    }
                />

                {/* PHIẾU KIỂM KÊ (chỉ Admin & Warehouse) */}
                <Route
                    path="/warehouse/stocktake"
                    element={
                        <WarehouseEditRoute>
                            <MainLayout>
                                <NpiRequestHistoryPage />
                            </MainLayout>
                        </WarehouseEditRoute>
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
        </Router>
        </ToastProvider>
        </ErrorBoundary>
    );
}

export default App;