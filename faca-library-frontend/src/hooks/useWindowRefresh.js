import { useEffect } from 'react';

/**
 * Triggers `onRefresh` when window regains focus, tab becomes visible, or any listed custom events fire.
 */
export default function useWindowRefresh(onRefresh, customEvents = []) {
    const eventsKey = customEvents.join(',');

    useEffect(() => {
        if (typeof onRefresh !== 'function') return undefined;

        const handleVisibility = () => {
            if (document.visibilityState === 'visible') {
                onRefresh();
            }
        };

        const eventList = eventsKey ? eventsKey.split(',') : [];
        window.addEventListener('focus', onRefresh);
        eventList.forEach((ev) => window.addEventListener(ev, onRefresh));
        document.addEventListener('visibilitychange', handleVisibility);

        return () => {
            window.removeEventListener('focus', onRefresh);
            eventList.forEach((ev) => window.removeEventListener(ev, onRefresh));
            document.removeEventListener('visibilitychange', handleVisibility);
        };
    }, [onRefresh, eventsKey]);
}
