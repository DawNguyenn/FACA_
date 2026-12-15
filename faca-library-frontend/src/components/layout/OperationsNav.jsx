import { NavLink } from 'react-router-dom';
import { ChartNoAxesCombined, ClipboardList, ScanLine, FileSpreadsheet, Home } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { getUserRoleId } from '../../services/authUtils';
import '../../styles/Operations.css';

export default function OperationsNav() {
    const { user } = useAuth();
    const role = getUserRoleId(user);
    const links = [
        ['/', Home, 'Trang chủ'],
        ['/work', ClipboardList, 'Việc của tôi'],
        ...([1,2,3,5].includes(role) ? [['/analytics', ChartNoAxesCombined, 'Phân tích FA']] : []),
        ['/samples', ScanLine, 'Hồ sơ mẫu'],
        ...([1,3].includes(role) ? [['/warehouse/import-lots', FileSpreadsheet, 'Nhập Excel']] : []),
    ];
    return <nav className="ops-nav" aria-label="Điều hành">
        <div>{links.map(([to, Icon, label]) =>
            <NavLink key={to} to={to} end><Icon size={16}/>{label}</NavLink>)}</div>
    </nav>;
}
