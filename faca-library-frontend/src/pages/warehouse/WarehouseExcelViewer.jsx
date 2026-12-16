import { useCallback } from 'react';
import WarehouseToolbar from '../../components/warehouse/WarehouseToolbar';
import StagingViewerLayout from '../../components/warehouse/StagingViewerLayout';
import { FALLBACK_SOURCES, makeColumnLabel } from '../../components/warehouse/warehouseConfig';
import useWarehouseSources from '../../hooks/useWarehouseSources';

const REFRESH_EVENTS = ['warehouse:updated', 'lab:updated', 'facts:warehouse-updated'];

// Cột cơ bản hiển thị mặc định trên bảng chính (đồng bộ với nghiệp vụ kho/NPI/picking)
const WAREHOUSE_COMPACT_COLUMNS = [
    'Model',
    'Build',
    'Material',
    'Part_No',
    'Description',
    'Config',
    'Lot_ID',
    'Vendor',
    'Received_Date',
    'Receiving_Date',
    'Shipment_Qty',
    'Qty',
    'Qty_Ton_Kho',
    'Ton_Kho',
    'Tong_Qty_Ton',
    'Tong_ton',
    'Location',
    'IQA_Result',
];

export default function WarehouseExcelViewer() {
    const { sources, source, setSource } = useWarehouseSources({ fallbackSources: FALLBACK_SOURCES });

    const renderToolbar = useCallback((toolbarProps) => (
        <WarehouseToolbar {...toolbarProps} canEdit={false} actionMsg={null} />
    ), []);

    return (
        <StagingViewerLayout
            sources={sources}
            source={source}
            setSource={setSource}
            fallbackSource={FALLBACK_SOURCES[0]}
            storageCollapseKey="warehouse_sheet_header_collapsed"
            refreshEvents={REFRESH_EVENTS}
            enableWindowRefresh
            compactColumns={WAREHOUSE_COMPACT_COLUMNS}
            maxCompactColumns={8}
            renderToolbar={renderToolbar}
            getLabelFor={makeColumnLabel}
        />
    );
}