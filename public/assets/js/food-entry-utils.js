(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    root.FitAIFoodEntryUtils = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    const nutrients = ['calories', 'protein', 'carbs', 'fat', 'fiber'];

    function round(value, decimals) {
        const factor = 10 ** decimals;
        return Math.round((value + Number.EPSILON) * factor) / factor;
    }

    function normalizeServingAmount(value) {
        const amount = Number(value);
        if (!Number.isFinite(amount) || amount < 1 || amount > 2000) {
            throw new RangeError('Portion must be between 1 and 2000 g or ml.');
        }
        return round(amount, 1);
    }

    function scaleFoodEntry(entry, requestedAmount, servingUnit) {
        const unit = servingUnit || (entry.servingMl != null ? 'ml' : 'g');
        if (!['g', 'ml'].includes(unit) || (unit === 'ml' && entry.servingGrams != null)
            || (unit === 'g' && entry.servingMl != null)) {
            throw new TypeError('Serving units cannot be mixed when editing a food entry.');
        }
        const amount = normalizeServingAmount(requestedAmount);
        const currentAmount = normalizeServingAmount(
            unit === 'ml' ? (entry.servingMl || 100) : (entry.servingGrams || 100)
        );
        const ratio = amount / currentAmount;
        const scaled = unit === 'ml' ? { servingMl: amount } : { servingGrams: amount };

        nutrients.forEach((nutrient) => {
            if (entry[nutrient] == null) {
                scaled[nutrient] = null;
                return;
            }
            const value = Number(entry[nutrient]);
            if (!Number.isFinite(value) || value < 0) throw new TypeError(`Invalid ${nutrient} value.`);
            scaled[nutrient] = round(value * ratio, nutrient === 'calories' ? 0 : 1);
        });
        return scaled;
    }

    return {
        normalizeServingAmount,
        normalizeServingGrams: normalizeServingAmount,
        scaleFoodEntry
    };
}));
