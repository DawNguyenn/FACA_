import { useState } from 'react';

/**
 * GridTextEditor — uncontrolled cell editor for react-data-grid.
 * Local state avoids re-rendering the entire grid on each keystroke while still
 * syncing draft edits back to RDG's activePosition.row.
 */
export default function GridTextEditor({ row, column, onRowChange, onClose }) {
    const [value, setValue] = useState(() => String(row[column.key] ?? ''));

    const handleChange = (e) => {
        const next = e.target.value;
        setValue(next);
        onRowChange({ ...row, [column.key]: next });
    };

    const handleBlur = () => onClose(true, false);

    const handleKeyDown = (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            e.stopPropagation();
            onClose(true, false);
        }
    };

    return (
        <input
            autoFocus
            type="text"
            value={value}
            onChange={handleChange}
            onBlur={handleBlur}
            onKeyDown={handleKeyDown}
            style={{
                width: '100%',
                height: '100%',
                padding: '0 8px',
                border: '2px solid #217346',
                fontSize: 13,
                outline: 'none',
            }}
        />
    );
}
