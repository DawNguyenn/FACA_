/**
 * Case-insensitive option filter for Ant Design Select / AutoComplete (matches value or label).
 */
export const filterOptionByText = (input, option) =>
    String(option?.value ?? option?.label ?? '')
        .toLowerCase()
        .includes(String(input || '').trim().toLowerCase());

/**
 * Case-insensitive option filter matching only option.label.
 */
export const filterByLabel = (inputValue, option) =>
    String(option?.label || '')
        .toLowerCase()
        .includes(String(inputValue || '').toLowerCase());
