import useStagingSources from './useStagingSources';
import { LAB_FALLBACK_SOURCES, isLabSource, sanitizeLabSources } from '../components/lab/labConfig';

const filterLab = (s) => isLabSource(s.key);

export default function useLabSources() {
    return useStagingSources({
        fallbackSources: LAB_FALLBACK_SOURCES,
        filterFn: filterLab,
        transformFn: sanitizeLabSources,
    });
}
