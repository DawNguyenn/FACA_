import { useCallback } from 'react';
import WarehouseToolbar from '../../components/warehouse/WarehouseToolbar';
import StagingManagementLayout from '../../components/warehouse/StagingManagementLayout';
import { FALLBACK_SOURCES, columnLabel } from '../../components/warehouse/warehouseConfig';
import useWarehouseSources from '../../hooks/useWarehouseSources';

const MESSAGES = {
    invalidNew: 'Nhập key + tên hiển thị (vd key=pkd28, tên=PKD28).',
    createOk: 'Đã tạo sheet mới.',
    createFail: 'Tạo sheet thất bại.',
    deleteOk: 'Đã xoá sheet.',
    deleteFail: 'Xoá sheet thất bại.',
};

export default function WarehouseEditPage() {
    const { sources, templates, source, setSource, reloadSources } = useWarehouseSources({
        fallbackSources: FALLBACK_SOURCES,
    });

    const renderToolbar = useCallback(({ onOpenDelete, onOpenAdd, ...rest }) => (
        <WarehouseToolbar
            {...rest}
            onOpenDeleteSheet={onOpenDelete}
            onOpenAddSheet={onOpenAdd}
        />
    ), []);

    return (
        <StagingManagementLayout
            sources={sources}
            templates={templates}
            source={source}
            setSource={setSource}
            reloadSources={reloadSources}
            fallbackSources={FALLBACK_SOURCES}
            defaultTemplateKey="npi"
            canEdit
            storageCollapseKey="warehouse_sheet_header_collapsed"
            labelFor={columnLabel}
            renderToolbar={renderToolbar}
            messages={MESSAGES}
        />
    );
}
