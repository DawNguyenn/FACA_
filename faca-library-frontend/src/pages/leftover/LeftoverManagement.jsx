import { useCallback } from 'react';
import LeftoverToolbar from '../../components/leftover/LeftoverToolbar';
import StagingManagementLayout from '../../components/warehouse/StagingManagementLayout';
import useLeftoverSources from '../../hooks/useLeftoverSources';
import {
    LEFTOVER_FALLBACK_SOURCES,
    LEFTOVER_FALLBACK_TEMPLATES_MAP,
    LEFTOVER_SYSTEM_KEYS,
    leftoverColumnLabel,
    normalizeLeftoverKey,
} from '../../components/leftover/leftoverConfig';
import { canEditWarehouse } from '../../services/authUtils';

const NEW_MODAL_CONFIG = {
    title: 'Tạo sheet Leftover mới',
    description: 'Tự tạo bảng dbo.Leftover_* + đăng ký vào danh mục. Xong là nhập liệu + lưu ngay, không cần sửa code.',
    submitLabel: 'Tạo sheet',
};

const DELETE_MODAL_CONFIG = {
    itemNoun: 'sheet Leftover',
    title: 'Quản lý / Xóa sheet Leftover',
};

const MESSAGES = {
    invalidNew: 'Nhập key + tên hiển thị (vd key=leftover_qc_y27, tên=QC Y27).',
    createOk: 'Đã tạo sheet Leftover mới.',
    createFail: 'Tạo sheet Leftover thất bại.',
    deleteOk: 'Đã xoá sheet Leftover.',
    deleteFail: 'Xoá sheet Leftover thất bại.',
};

const BACK_LINK = { to: '/leftover-view', label: '← Về Dữ liệu Leftover' };

export default function LeftoverManagement() {
    const canEdit = canEditWarehouse();
    const { sources, templates, source, setSource, reloadSources } = useLeftoverSources();

    const renderToolbar = useCallback(({ onOpenDelete, onOpenAdd, ...rest }) => (
        <LeftoverToolbar
            title="Chỉnh sửa dữ liệu Leftover"
            subtitle="Quản lý Leftover"
            accent="emerald"
            showSheetActions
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
            fallbackSources={LEFTOVER_FALLBACK_SOURCES}
            fallbackTemplatesMap={LEFTOVER_FALLBACK_TEMPLATES_MAP}
            systemKeys={LEFTOVER_SYSTEM_KEYS}
            defaultTemplateKey="leftover"
            normalizeKey={normalizeLeftoverKey}
            canEdit={canEdit}
            storageCollapseKey="leftover_sheet_header_collapsed"
            headerAccent="emerald"
            labelFor={leftoverColumnLabel}
            renderToolbar={renderToolbar}
            newModalConfig={NEW_MODAL_CONFIG}
            deleteModalConfig={DELETE_MODAL_CONFIG}
            messages={MESSAGES}
            backLink={BACK_LINK}
        />
    );
}
