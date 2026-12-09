import { useEffect, useState } from 'react';
import { fetchLabModelConfigOptions } from '../services/labService';

/**
 * Shared hook to load suggested Model and Config options for Lab forms and filters.
 */
export default function useLabModelConfigOptions() {
    const [models, setModels] = useState([]);
    const [configs, setConfigs] = useState([]);

    useEffect(() => {
        const controller = new AbortController();
        let cancelled = false;

        fetchLabModelConfigOptions({ signal: controller.signal })
            .then((res) => {
                if (cancelled) return;
                const data = res && res.success ? res : {};
                setModels(Array.isArray(data.models) ? data.models : []);
                setConfigs(Array.isArray(data.configs) ? data.configs : []);
            })
            .catch((err) => {
                if (cancelled || err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED') {
                    return;
                }
                console.error('Không tải được danh sách Model/Config Lab:', err);
            });

        return () => {
            cancelled = true;
            controller.abort();
        };
    }, []);

    return { models, configs };
}
