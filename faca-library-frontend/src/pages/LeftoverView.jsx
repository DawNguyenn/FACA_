import { useCallback } from 'react';
import LeftoverToolbar from '../components/leftover/LeftoverToolbar';
import StagingViewerLayout from '../components/warehouse/StagingViewerLayout';
import useLeftoverSources from '../hooks/useLeftoverSources';
import { LEFTOVER_FALLBACK_SOURCES, leftoverColumnLabel } from '../components/leftover/leftoverConfig';

export default function LeftoverView() {
    const { sources, source, setSource } = useLeftoverSources();

    const getLabelFor = useCallback(() => leftoverColumnLabel, []);

    const renderToolbar = useCallback((toolbarProps) => (
        <LeftoverToolbar
            title="Dữ liệu Leftover"
            subtitle="Dữ liệu Leftover"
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
            renderToolbar={renderToolbar}
            getLabelFor={getLabelFor}
        />
    );
}
