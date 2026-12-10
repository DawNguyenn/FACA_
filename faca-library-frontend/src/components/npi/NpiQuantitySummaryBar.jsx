import { useMemo } from 'react';
import { summarizeNpiQuantities } from './npiConfig';

/**
 * NpiQuantitySummaryBar — Display total quantity (Total Quantity) by unit
 * ONLY when the item list has 2 or more lines (lines.length >= 2).
 * Shared for NPI form creation, PM approval modal, warehouse outbound modal and history.
 */
export default function NpiQuantitySummaryBar({ lines = [], style = {} }) {
    const summary = useMemo(() => summarizeNpiQuantities(lines), [lines]);

    if (!summary.show) return null;

    return (
        <div
            style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                marginTop: 12,
                marginBottom: 16,
                padding: '10px 14px',
                borderRadius: 10,
                background: '#f0f7ff',
                border: '1px solid #bae0ff',
                ...style,
            }}
        >
            <div style={{ fontSize: 13.5, fontWeight: 600, color: '#17375E' }}>
                Total ({summary.lineCount}):
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                {summary.byUnit.map((item) => (
                    <span
                        key={item.unit}
                        style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            padding: '3px 10px',
                            borderRadius: 999,
                            background: '#17375E',
                            color: '#ffffff',
                            fontSize: 13,
                            fontWeight: 700,
                        }}
                    >
                        {item.text}
                    </span>
                ))}
            </div>
        </div>
    );
}
