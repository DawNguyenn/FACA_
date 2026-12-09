import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchWarehouseSources } from '../services/warehouseService';

/**
 * useStagingSources — shared hook for loading staging sheet sources from GET /warehouse/sources,
 * filtering by domain (Warehouse / Lab / Leftover), and falling back cleanly when offline.
 */
export default function useStagingSources({
    fallbackSources = [],
    filterFn,
    transformFn,
    keepEmptyFallback = true,
} = {}) {
    const initialSources = transformFn ? transformFn(fallbackSources) : fallbackSources;
    const [sources, setSources] = useState(() => initialSources);
    const [templates, setTemplates] = useState({});
    const [source, setSource] = useState(() => initialSources[0]?.key || '');

    const configRef = useRef({ fallbackSources, filterFn, transformFn, keepEmptyFallback });
    useEffect(() => {
        configRef.current = { fallbackSources, filterFn, transformFn, keepEmptyFallback };
    });

    const applyResponse = useCallback((res, selectKey) => {
        const {
            fallbackSources: fb,
            filterFn: filter,
            transformFn: transform,
            keepEmptyFallback: useFbOnEmpty,
        } = configRef.current;

        if (!res || !res.success || !Array.isArray(res.sources)) return null;

        const filtered = filter ? res.sources.filter(filter) : res.sources;
        const transformed = transform ? transform(filtered) : filtered;
        if (!transformed.length && !useFbOnEmpty) return null;

        const list = transformed.length ? transformed : (transform ? transform(fb) : fb);
        setSources(list);
        setTemplates(res.templates || {});
        setSource((current) => {
            if (selectKey && list.some((s) => s.key === selectKey)) return selectKey;
            if (!list.some((s) => s.key === current)) return list[0]?.key || '';
            return current;
        });
        return res;
    }, []);

    const reloadSources = useCallback(async (selectKey) => {
        try {
            const res = await fetchWarehouseSources();
            return applyResponse(res, selectKey);
        } catch {
            return null;
        }
    }, [applyResponse]);

    useEffect(() => {
        let cancelled = false;
        (async () => {
            try {
                const res = await fetchWarehouseSources();
                if (!cancelled) applyResponse(res);
            } catch {
                // keep fallback sources
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [applyResponse]);

    return { sources, templates, source, setSource, reloadSources };
}
