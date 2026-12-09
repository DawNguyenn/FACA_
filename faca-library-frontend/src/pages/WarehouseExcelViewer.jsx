import { useCallback } from 'react';
import WarehouseToolbar from '../components/warehouse/WarehouseToolbar';
import StagingViewerLayout from '../components/warehouse/StagingViewerLayout';
import { FALLBACK_SOURCES, makeColumnLabel } from '../components/warehouse/warehouseConfig';
import useWarehouseSources from '../hooks/useWarehouseSources';

const REFRESH_EVENTS = ['warehouse:updated', 'lab:updated', 'facts:warehouse-updated'];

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
            renderToolbar={renderToolbar}
            getLabelFor={makeColumnLabel}
        />
    );
}