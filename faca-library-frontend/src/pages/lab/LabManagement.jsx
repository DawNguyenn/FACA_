import { useCallback } from 'react';
import LabToolbar from '../../components/lab/LabToolbar';
import StagingManagementLayout from '../../components/warehouse/StagingManagementLayout';
import useLabSources from '../../hooks/useLabSources';
import {
    LAB_FALLBACK_SOURCES,
    LAB_FALLBACK_TEMPLATES_MAP,
    LAB_SYSTEM_KEYS,
    labColumnLabel,
    normalizeLabKey,
} from '../../components/lab/labConfig';
import { canEditWarehouse } from '../../services/authUtils';

const NEW_MODAL_CONFIG = {
    title: 'Tạo sheet Lab mới',
    description: 'Tự tạo bảng SQL (18 cột chuẩn Lab) + đăng ký vào danh mục. Xong là xem + nhập liệu ngay.',
    submitLabel: 'Tạo sheet',
};

const DELETE_MODAL_CONFIG = {
    itemNoun: 'sheet',
    title: 'Quản lý / Xóa Sheet Lab',
};

const MESSAGES = {
    invalidNew: 'Nhập key + tên hiển thị (vd key=lab_qc_y27, tên=QC Y27).',
    createOk: 'Đã tạo sheet Lab mới.',
    createFail: 'Tạo sheet Lab thất bại.',
    deleteOk: 'Đã xoá sheet Lab.',
    deleteFail: 'Xoá sheet Lab thất bại.',
};

const BACK_LINK = { to: '/lab-view', label: '← Về Dữ liệu Lab' };

export default function LabManagement() {
    const canEdit = canEditWarehouse();
    const { sources, templates, source, setSource, reloadSources } = useLabSources();

    const renderToolbar = useCallback(({ onOpenDelete, onOpenAdd, ...rest }) => (
        <LabToolbar
            title="Chỉnh sửa dữ liệu Lab"
            {...rest}
            onOpenDeleteSource={onOpenDelete}
            onOpenAddSource={onOpenAdd}
        />
    ), []);

    return (
        <StagingManagementLayout
            sources={sources}
            templates={templates}
            source={source}
            setSource={setSource}
            reloadSources={reloadSources}
            fallbackSources={LAB_FALLBACK_SOURCES}
            fallbackTemplatesMap={LAB_FALLBACK_TEMPLATES_MAP}
            systemKeys={LAB_SYSTEM_KEYS}
            defaultTemplateKey="lab"
            normalizeKey={normalizeLabKey}
            canEdit={canEdit}
            storageCollapseKey="lab_sheet_header_collapsed"
            headerAccent="rose"
            labelFor={labColumnLabel}
            renderToolbar={renderToolbar}
            newModalConfig={NEW_MODAL_CONFIG}
            deleteModalConfig={DELETE_MODAL_CONFIG}
            messages={MESSAGES}
            backLink={BACK_LINK}
        />
    );
}
