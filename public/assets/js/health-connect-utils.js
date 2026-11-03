(function exposeHealthConnectUtils(root) {
    function normalizeEntries(entries) {
        return (Array.isArray(entries) ? entries : [])
            .filter((entry) => (
                entry
                && typeof entry.dateKey === 'string'
                && /^\d{4}-\d{2}-\d{2}$/.test(entry.dateKey)
                && entry.source === 'health_connect'
                && Number.isInteger(entry.steps)
                && entry.steps >= 0
                && entry.steps <= 100000
                && Number.isInteger(entry.activeMinutes)
                && entry.activeMinutes >= 0
                && entry.activeMinutes <= 1440
                && (entry.weightKg === null || (
                    typeof entry.weightKg === 'number'
                    && Number.isFinite(entry.weightKg)
                    && entry.weightKg >= 0
                    && entry.weightKg <= 500
                ))
                && (entry.sleepHours === null || (
                    typeof entry.sleepHours === 'number'
                    && Number.isFinite(entry.sleepHours)
                    && entry.sleepHours >= 0
                    && entry.sleepHours <= 24
                ))
            ))
            .sort((left, right) => right.dateKey.localeCompare(left.dateKey));
    }

    function renderEntries(entries, tableBody, status) {
        if (!tableBody || !status) return [];
        const normalized = normalizeEntries(entries);
        const rows = normalized.map((entry) => {
            const row = root.document.createElement('tr');
            [
                entry.dateKey,
                entry.steps.toLocaleString(),
                `${entry.activeMinutes} phút`,
                entry.weightKg === null ? '—' : `${entry.weightKg.toFixed(1)} kg`,
                entry.sleepHours === null ? '—' : `${entry.sleepHours.toFixed(1)} giờ`
            ].forEach((value) => {
                const cell = root.document.createElement('td');
                cell.textContent = value;
                row.appendChild(cell);
            });
            return row;
        });
        tableBody.replaceChildren(...rows);
        status.textContent = normalized.length
            ? `Đã tải ${normalized.length} ngày dữ liệu Health Connect.`
            : 'Chưa có dữ liệu đồng bộ. Hãy đồng bộ từ ứng dụng FitAI Health Connect trên điện thoại.';
        return normalized;
    }

    const utils = { normalizeEntries, renderEntries };
    if (typeof module !== 'undefined' && module.exports) module.exports = utils;
    if (root) root.FitAIHealthConnectUtils = utils;
})(typeof window !== 'undefined' ? window : globalThis);
