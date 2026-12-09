import { useCallback, useState } from 'react';

/**
 * Persists SheetHeaderCard collapsed state in localStorage.
 */
export default function useSheetHeaderCollapse(storageKey) {
    const [collapsed, setCollapsed] = useState(
        () => localStorage.getItem(storageKey) === '1',
    );

    const toggleCollapsed = useCallback(() => {
        setCollapsed((prev) => {
            const next = !prev;
            localStorage.setItem(storageKey, next ? '1' : '0');
            return next;
        });
    }, [storageKey]);

    return [collapsed, toggleCollapsed];
}
