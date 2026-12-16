import { useCallback } from 'react';
import LeftoverToolbar from '../../components/leftover/LeftoverToolbar';
import StagingViewerLayout from '../../components/warehouse/StagingViewerLayout';
import useLeftoverSources from '../../hooks/useLeftoverSources';
import { LEFTOVER_FALLBACK_SOURCES, leftoverColumnLabel } from '../../components/leftover/leftoverConfig';

const REFRESH_EVENTS = ['leftover:updated'];

// Cột cơ bản hiển thị mặc định cho Dữ liệu Leftover
const LEFTOVER_COMPACT_COLUMNS = [
    'Model',
    'Build',
    'Sample_Type',
    'Material',
    'Part_No',
    'Part_Number',
    'Description',
    'Barcode',
    'Config',
    'Lot_ID',
    'Qty',
    'Qty_Ton_Kho',
    'Ton_Kho',
    'Analysis_Status',
    'Status',
    'Received_Date',
    'Location',
    'Note',
    'Ghi_Chu',
];

export default function LeftoverView() {
    const { sources, source, setSource } = useLeftoverSources();

    const getLabelFor = useCallback(() => leftoverColumnLabel, []);

    const renderToolbar = useCallback((toolbarProps) => (
        <LeftoverToolbar
            title="Dữ liệu Leftover"
            subtitle="Tra cứu và theo dõi vật tư Leftover Y26–Y27 theo từng dự án."
            accent="emerald"
            {...toolbarProps}
            canEdit={false}
            actionMsg={null}
        />
    ), []);

    return (
        <StagingViewerLayout
            sources={sources}
            source={source}
            setSource={setSource}
            fallbackSource={LEFTOVER_FALLBACK_SOURCES[0]}
            storageCollapseKey="leftover_sheet_header_collapsed"
            headerAccent="emerald"
            refreshEvents={REFRESH_EVENTS}
            enableWindowRefresh
            compactColumns={LEFTOVER_COMPACT_COLUMNS}
            maxCompactColumns={8}
            renderToolbar={renderToolbar}
            getLabelFor={getLabelFor}
        />
    );
}
