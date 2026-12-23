export function paginateClaimMonths<T extends { date: string }>(rows: readonly T[], pages: Record<string, number> = {}) {
  const grouped = new Map<string, T[]>();
  for (const row of rows) {
    const key = /^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(row.date) ? row.date.slice(0, 7) : 'unknown';
    const items = grouped.get(key) ?? [];
    items.push(row);
    grouped.set(key, items);
  }
  return [...grouped].sort(([a], [b]) => a === 'unknown' ? 1 : b === 'unknown' ? -1 : b.localeCompare(a)).map(([key, items]) => {
    const requested = pages[key];
    const page = Math.min(Number.isSafeInteger(requested) && requested > 0 ? requested : 1, Math.max(1, Math.ceil(items.length / 50)));
    return { key, label: key === 'unknown' ? '매출 기준월 미확인' : `${Number(key.slice(0, 4))}년 ${Number(key.slice(5, 7))}월`, total: items.length, page,
      rows: items.slice((page - 1) * 50, page * 50) };
  });
}
