import { getCurrentUser } from '../services/authUtils';

/**
 * Strip email addresses and leading punctuation from a display name / signature.
 * Example: "user@lg.com - Nguyen Van A" -> "Nguyen Van A"
 */
export const stripEmailPrefix = (val) => {
    if (!val) return '';
    return String(val)
        .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '')
        .replace(/^[-–—|:/,\s]+/, '')
        .trim();
};

/**
 * Extract the display name of the currently logged-in user from localStorage.
 */
export const getDefaultUserName = () => {
    const user = getCurrentUser();
    return user?.full_name || user?.fullName || user?.username || '';
};

export { getCurrentUser };
