import { Badge, Tag } from 'antd';

/**
 * StatusBadge — chuẩn hóa hiển thị nhãn trạng thái (Ant Design Tag hoặc Badge)
 * dùng chung cho các màn hình NPI, Lab Picking, Lab Inbound/Return và Analysis.
 */
export default function StatusBadge({
    status,
    map = {},
    variant = 'tag',
    fallbackLabel,
    fallbackColor = 'default',
    style,
}) {
    const key = status || '';
    const meta = map[key] || {
        label: fallbackLabel ?? (key || '-'),
        text: fallbackLabel ?? (key || '-'),
        color: fallbackColor,
        badgeStatus: 'default',
    };

    if (variant === 'badge') {
        return <Badge status={meta.badgeStatus || 'default'} text={meta.text || meta.label} style={style} />;
    }

    return (
        <Tag color={meta.color || fallbackColor} icon={meta.icon} style={style}>
            {meta.label || meta.text || key || '-'}
        </Tag>
    );
}
