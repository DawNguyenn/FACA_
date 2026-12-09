import useStagingSources from './useStagingSources';
import { isLabSource } from '../components/lab/labConfig';
import { isLeftoverSource } from '../components/leftover/leftoverConfig';

const isWarehouseOnly = (s) => !isLabSource(s.key) && !isLeftoverSource(s.key);

export default function useWarehouseSources({ fallbackSources = [] } = {}) {
    return useStagingSources({
        fallbackSources,
        filterFn: isWarehouseOnly,
        keepEmptyFallback: false,
    });
}
