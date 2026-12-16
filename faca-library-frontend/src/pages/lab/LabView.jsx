import { useCallback } from 'react';
import LabToolbar from '../../components/lab/LabToolbar';
import StagingViewerLayout from '../../components/warehouse/StagingViewerLayout';
import useLabSources from '../../hooks/useLabSources';
import { LAB_FALLBACK_SOURCES, labColumnLabel } from '../../components/lab/labConfig';

const REFRESH_EVENTS = ['lab:updated'];

// Cột cơ bản hiển thị mặc định cho Dữ liệu Lab (ẩn các cột phụ vào Drawer Chi tiết)
const LAB_COMPACT_COLUMNS = [
    'Sample_Type',
    'Model',
    'Barcode',
    'Config',
    'Failure_Type',
    'Received_Date',
    'Analysis_Status',
    'DRI_FA',
];

export default function LabView() {
    const { sources, source, setSource } = useLabSources();

    const getLabelFor = useCallback(() => labColumnLabel, []);

    const renderToolbar = useCallback((toolbarProps) => (
        <LabToolbar title="Quản lý Lab" {...toolbarProps} canEdit={false} actionMsg={null} />
    ), []);

    return (
        <StagingViewerLayout
            sources={sources}
            source={source}
            setSource={setSource}
            fallbackSource={LAB_FALLBACK_SOURCES[0]}
            storageCollapseKey="lab_sheet_header_collapsed"
            headerAccent="rose"
            refreshEvents={REFRESH_EVENTS}
            enableWindowRefresh
            compactColumns={LAB_COMPACT_COLUMNS}
            maxCompactColumns={8}
            renderToolbar={renderToolbar}
            getLabelFor={getLabelFor}
        />
    );
}
