(function exposeFoodQuantityUtils(root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    root.FitAIFoodQuantityUtils = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function createFoodQuantityUtils() {
    const LABEL_ALIASES = Object.freeze({
        banana: ['banana', 'chuoi'],
        apple: ['apple', 'tao'],
        sandwich: ['sandwich', 'banh mi sandwich'],
        orange: ['orange', 'cam'],
        broccoli: ['broccoli', 'bong cai xanh', 'súp lơ xanh'],
        carrot: ['carrot', 'ca rot'],
        'hot dog': ['hot dog', 'hotdog'],
        pizza: ['pizza', 'banh pizza'],
        donut: ['donut', 'doughnut', 'banh donut'],
        cake: ['cake', 'banh kem']
    });
    const NUTRIENTS = ['calories', 'protein', 'carbs', 'fat', 'fiber'];

    function normalizeName(value) {
        return typeof value === 'string'
            ? value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase()
                .replace(/[^a-z0-9]+/g, ' ').trim()
            : '';
    }

    function suggestQuantity(candidate, counts) {
        const recognizedNames = [
            normalizeName(candidate?.recognizedFoodName),
            normalizeName(candidate?.recognizedFoodDisplayName)
        ].filter(Boolean);
        const matchingCounts = (Array.isArray(counts) ? counts : [])
            .filter(({ label, count }) => {
                const aliases = LABEL_ALIASES[label];
                return Number.isInteger(count) && count > 0 && Array.isArray(aliases)
                    && aliases.some((alias) => recognizedNames.includes(normalizeName(alias)));
            });
        return matchingCounts.length === 1 ? matchingCounts[0].count : 1;
    }

    function scaleNutritionByQuantity(candidate, quantity) {
        if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100) {
            throw new RangeError('Số khẩu phần phải là số nguyên từ 1 đến 100.');
        }
        const servingAmount = Number(candidate?.servingAmount);
        const servingUnit = candidate?.servingUnit;
        if (!Number.isFinite(servingAmount) || servingAmount < 1
            || !['g', 'ml'].includes(servingUnit)) {
            throw new TypeError('Cần có khẩu phần và đơn vị hợp lệ.');
        }
        const totalAmount = servingAmount * quantity;
        if (totalAmount > 2000) {
            throw new RangeError('Tổng khẩu phần không được vượt quá 2.000 g hoặc ml.');
        }

        const scaled = { ...candidate, servingAmount: totalAmount, quantity };
        NUTRIENTS.forEach((nutrient) => {
            const value = candidate[nutrient];
            if (value == null) {
                scaled[nutrient] = null;
                return;
            }
            if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
                throw new TypeError(`Giá trị ${nutrient} không hợp lệ.`);
            }
            scaled[nutrient] = nutrient === 'calories'
                ? Math.round(value * quantity)
                : Math.round((value * quantity + Number.EPSILON) * 10) / 10;
        });
        if (servingUnit === 'g') scaled.grams = totalAmount;
        return scaled;
    }

    return { scaleNutritionByQuantity, suggestQuantity };
}));
