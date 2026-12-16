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

const Login = lazy(() => import('./pages/auth/Login'));
const Register = lazy(() => import('./pages/auth/Register'));
const ForgotPassword = lazy(() => import('./pages/auth/ForgotPassword'));
const ResetPassword = lazy(() => import('./pages/auth/ResetPassword'));
const MyWorkspace = lazy(() => import('./pages/operations/MyWorkspace'));
const Analytics = lazy(() => import('./pages/operations/Analytics'));
const SampleProfile = lazy(() => import('./pages/operations/SampleProfile'));
const ImportLots = lazy(() => import('./pages/warehouse/ImportLots'));
const Home = lazy(() => import('./pages/Home'));
const AdminDashboard = lazy(() => import('./pages/admin/AdminDashboard'));
const AdminRoleRequests = lazy(() => import('./pages/admin/AdminRoleRequestsPage'));
const AdminBannerManagement = lazy(() => import('./pages/admin/AdminBannerManagement'));
const AdminAnnouncementsPage = lazy(() => import('./pages/admin/AdminAnnouncementsPage'));
const ProfilePage = lazy(() => import('./pages/profile/Profile'));
const UserProfilePage = lazy(() => import('./pages/profile/UserProfilePage'));
const ErrorReportsPage = lazy(() => import('./pages/ErrorReportsPage'));
const RoleRequestPage = lazy(() => import('./pages/profile/RoleRequestPage'));
const WarehouseExcelViewer = lazy(() => import('./pages/warehouse/WarehouseExcelViewer'));
const WarehouseEditPage = lazy(() => import('./pages/warehouse/WarehouseEditPage'));
const LabView = lazy(() => import('./pages/lab/LabView'));
const LabManagement = lazy(() => import('./pages/lab/LabManagement'));
const LabPickingManager = lazy(() => import('./pages/lab/LabPickingManager'));
const LeftoverView = lazy(() => import('./pages/leftover/LeftoverView'));
const LeftoverManagement = lazy(() => import('./pages/leftover/LeftoverManagement'));
const InventoryLotsPage = lazy(() => import('./pages/warehouse/InventoryLotsPage'));
const AuditLogPage = lazy(() => import('./pages/warehouse/AuditLogPage'));
const SlideSearchPage = lazy(() => import('./pages/SlideSearchPage'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'));
const LabInboundOrderForm = lazy(() => import('./pages/warehouse/LabInboundOrderForm'));
const MaterialIssuanceForm = lazy(() => import('./pages/warehouse/MaterialIssuanceForm'));
const NpiRequestHistoryPage = lazy(() => import('./pages/npi/NpiRequestHistoryPage'));
const PickingRequestForm = lazy(() => import('./pages/warehouse/PickingRequestForm'));
const InventoryTransactionsPage = lazy(() => import('./pages/warehouse/InventoryTransactionsPage'));
const NpiPmConfirmPage = lazy(() => import('./pages/npi/NpiPmConfirmPage'));
const NpiWarehouseConfirmPage = lazy(() => import('./pages/npi/NpiWarehouseConfirmPage'));
const MbomManagement = lazy(() => import('./pages/warehouse/MbomManagement'));
const HelpCenterPage = lazy(() => import('./pages/HelpCenterPage'));

const PageLoader = () => (
    <div className="flex min-h-[60vh] items-center justify-center">
        <div className="flex flex-col items-center gap-3">
            <div className="h-9 w-9 animate-spin rounded-full border-3 border-slate-200 border-t-[#17375E]" />
            <span className="text-xs font-medium text-slate-500">Đang tải trang...</span>
        </div>
    </div>
);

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

const ProtectedRoute = ({ children }) => {
    const token = localStorage.getItem('token');
    if (!token) {
        return <Navigate to="/login" replace />;
    }
    return children;
};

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

// Keep assistant mounted across SPA routes to preserve chat state; hide on auth screens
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
                <Route path="/work" element={<ProtectedRoute><MainLayout><MyWorkspace /></MainLayout></ProtectedRoute>} />
                <Route path="/analytics" element={<ProtectedRoute><MainLayout><Analytics /></MainLayout></ProtectedRoute>} />
                <Route path="/samples" element={<ProtectedRoute><MainLayout><SampleProfile /></MainLayout></ProtectedRoute>} />
                <Route path="/warehouse/import-lots" element={<WarehouseEditRoute><MainLayout><ImportLots /></MainLayout></WarehouseEditRoute>} />
                <Route path="/login" element={<Login />} />
                <Route path="/register" element={<Register />} />

                <Route path="/forgot-password" element={<ForgotPassword />} />
                <Route path="/reset-password" element={<ResetPassword />} />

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