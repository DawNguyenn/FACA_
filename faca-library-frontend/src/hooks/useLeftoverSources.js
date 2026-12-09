import useStagingSources from './useStagingSources';
import { LEFTOVER_FALLBACK_SOURCES, isLeftoverSource } from '../components/leftover/leftoverConfig';

const filterLeftover = (s) => isLeftoverSource(s.key);

export default function useLeftoverSources() {
    return useStagingSources({
        fallbackSources: LEFTOVER_FALLBACK_SOURCES,
        filterFn: filterLeftover,
    });
}
