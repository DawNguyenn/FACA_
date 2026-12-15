const transitions = {
  PENDING: ['IN_PROGRESS', 'DELIVERED', 'CANCELLED', 'REJECTED'],
  IN_PROGRESS: ['DELIVERED', 'CANCELLED', 'REJECTED'],
  DELIVERED: ['COMPLETED'],
};

function canTransition(from, to) {
  return Object.hasOwn(transitions, from) && transitions[from].includes(to);
}

function confirmedLines(lines, input, status, expectedTotal) {
  const overrides = new Map();
  for (const [i, item] of input.entries()) {
    const id = Number(item?.PickingLineID ?? item?.id ?? lines[i]?.PickingLineID);
    const raw = item?.ConfirmedQty ?? item?.confirmedQty;
    if (!Number.isInteger(id) || overrides.has(id) || raw == null || raw === '') {
      throw new Error('Chi tiết xác nhận không hợp lệ hoặc trùng dòng.');
    }
    overrides.set(id, Number(raw));
  }
  const result = lines.map(line => {
    const id = Number(line.PickingLineID);
    const requested = Number(line.Quantity);
    const previous = status === 'PENDING' ? requested : Number(line.ConfirmedQty ?? requested);
    const qty = overrides.get(id) ?? previous;
    overrides.delete(id);
    if (!Number.isFinite(qty) || qty < 0 || qty > requested || (status !== 'PENDING' && qty !== previous)) {
      throw new Error('Số lượng xác nhận không hợp lệ.');
    }
    return { ...line, ConfirmedQty: qty };
  });
  const total = result.reduce((sum, line) => sum + line.ConfirmedQty, 0);
  if (overrides.size || total <= 0 || (expectedTotal != null && expectedTotal !== '' &&
      (!Number.isFinite(Number(expectedTotal)) || Math.abs(total - Number(expectedTotal)) > 0.00001))) {
    throw new Error('Tổng số lượng xác nhận không khớp với chi tiết phiếu.');
  }
  return { result, total };
}

module.exports = { canTransition, confirmedLines };
