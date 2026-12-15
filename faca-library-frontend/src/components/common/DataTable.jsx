import { useState } from 'react';
import { Button, Checkbox, Popover, Table, Select } from 'antd';
import { getCurrentUser } from '../../services/authUtils';
import '../../styles/Operations.css';

export default function DataTable({ name, columns, size, ...props }) {
    const user = getCurrentUser();
    const key = ['table', user?.user_id ?? user?.id ?? user?.userId ?? user?.username, name].join('.');
    const [prefs, setPrefs] = useState(() => {
        try {
            const parsed = JSON.parse(localStorage.getItem(key));
            if (Array.isArray(parsed?.hidden)) return parsed;
        } catch { /* Preferences are optional. */ }
        return { hidden: [], compact: false };
    });
    const widths = prefs.widths || {};
    const visible = columns.filter(c => c.key === 'actions' || !prefs.hidden.includes(c.key))
        .sort((a,b) => Number(b.key === prefs.pinned) - Number(a.key === prefs.pinned))
        .map(col => {
            if (col.key === 'actions') return col;
            const width = Number(widths[col.key] || col.width) || 160;
            const resize = next => change({ ...prefs, widths: { ...widths, [col.key]: Math.min(640,Math.max(90,next)) } });
            return { ...col, width, fixed: prefs.pinned === col.key ? 'left' : col.fixed,
                title: <span className="ops-column-label">{col.title}
                    <span role="separator" tabIndex={0} aria-label={'Độ rộng ' + col.title} aria-valuenow={width}
                        aria-valuemin={90} aria-valuemax={640} aria-orientation="vertical" className="ops-resize"
                        onClick={e => e.stopPropagation()}
                        onKeyDown={e => {
                            if (!['ArrowLeft','ArrowRight'].includes(e.key)) return;
                            e.preventDefault(); resize(width + (e.key === 'ArrowRight' ? 12 : -12));
                        }}
                        onPointerDown={e => {
                            e.stopPropagation();
                            e.currentTarget.setPointerCapture(e.pointerId);
                            e.currentTarget.dataset.start = String(e.clientX);
                        }}
                        onPointerMove={e => {
                            if (e.currentTarget.hasPointerCapture(e.pointerId))
                                e.currentTarget.style.transform = 'translateX(' + (e.clientX - Number(e.currentTarget.dataset.start)) + 'px)';
                        }}
                        onLostPointerCapture={e => { e.currentTarget.style.transform = ''; }}
                        onPointerUp={e => {
                            if (e.currentTarget.hasPointerCapture(e.pointerId))
                                resize(width + e.clientX - Number(e.currentTarget.dataset.start));
                        }}/>
                </span> };
        });
    const options = columns.filter(c => c.key !== 'actions');
    function change(next) {
        setPrefs(next);
        try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* Session only. */ }
    }
    return <>
        <div className="flex items-center justify-end gap-2 px-3 py-2">
            <Checkbox checked={prefs.compact} onChange={e => change({ ...prefs, compact: e.target.checked })}>
                Thu gọn
            </Checkbox>
            <Popover trigger="click" placement="bottomRight" content={
                <div className="grid gap-2 min-w-48 max-h-[65vh] overflow-auto">
                    {options.map(c => {
                        const checked = !prefs.hidden.includes(c.key);
                        return <Checkbox key={c.key} checked={checked}
                            disabled={checked && options.filter(o => !prefs.hidden.includes(o.key)).length === 1}
                            onChange={() => change({ ...prefs, hidden: checked ?
                                [...prefs.hidden, c.key] : prefs.hidden.filter(k => k !== c.key) })}>
                            {c.title}
                        </Checkbox>;
                    })}
                    <Select aria-label="Ghim cột trái" placeholder="Ghim cột trái" allowClear value={prefs.pinned}
                        onChange={pinned => change({ ...prefs, pinned, hidden:prefs.hidden.filter(k => k !== pinned) })}
                        options={options.map(c => ({ value:c.key,label:c.title }))}/>
                    <Button type="link" onClick={() => change({ hidden: [], compact: false })}>Mặc định</Button>
                </div>
            }>
                <Button size="small">Chọn cột</Button>
            </Popover>
        </div>
        <Table {...props} size={prefs.compact ? 'small' : size} columns={visible} />
    </>;
}
