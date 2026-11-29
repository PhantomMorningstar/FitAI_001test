const OPEN_FOOD_FACTS_API = 'https://world.openfoodfacts.org/cgi/search.pl';
const FOOD_DATA_CENTRAL_API = 'https://api.nal.usda.gov/fdc/v1/foods/search';
const STOP_WORDS = new Set(['a', 'an', 'and', 'of', 'the', 'with']);
const PRODUCT_SIZE_TOKENS = new Set(['cl', 'g', 'kg', 'l', 'ml', 'mg', 'oz']);

function createSourceError(source, status) {
  const error = new Error(`${source} nutrition database request failed${status ? ` (${status})` : ''}.`);
  error.source = source;
  return error;
}

async function fetchJson(url, fetchImpl, headers = {}) {
  let response;
  try {
    response = await fetchImpl(url, {
      headers: { Accept: 'application/json', ...headers },
      signal: AbortSignal.timeout(15000)
    });
  } catch (error) {
    const wrapped = createSourceError('Nutrition');
    wrapped.cause = error;
    throw wrapped;
  }
  if (!response.ok) throw createSourceError('Nutrition', response.status);
  try {
    return await response.json();
  } catch (error) {
    const wrapped = createSourceError('Nutrition');
    wrapped.cause = error;
    throw wrapped;
  }
}

function normalizedTokens(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((token) => token.length > 1 && !STOP_WORDS.has(token));
}

function matchScore(query, text) {
  const queryTokens = [...new Set(normalizedTokens(query))];
  if (!queryTokens.length) return 0;
  const resultTokens = new Set(normalizedTokens(text));
  const matched = queryTokens.filter((token) => resultTokens.has(token)).length;
  const score = matched / queryTokens.length;
  return score >= 0.75 ? score : 0;
}

function openFoodFactsMatchScore(query, text) {
  const queryTokens = [...new Set(normalizedTokens(query))];
  const resultTokens = [...new Set(normalizedTokens(text))]
    .filter((token) => !/^\d+$/.test(token) && !PRODUCT_SIZE_TOKENS.has(token));
  if (!queryTokens.length || !resultTokens.length) return 0;

  const resultTokenSet = new Set(resultTokens);
  const matched = queryTokens.filter((token) => resultTokenSet.has(token)).length;
  const queryCoverage = matched / queryTokens.length;
  const productCoverage = matched / resultTokens.length;
  return queryCoverage === 1 && productCoverage >= 0.75 ? productCoverage : 0;
}

function normalizeNutrients(nutrients, servingAmount, servingUnit = 'g', sourceAmount = 100) {
  if (!nutrients || typeof nutrients !== 'object') return null;
  const calories = nutrients.calories;
  if (typeof calories !== 'number' || !Number.isFinite(calories) || calories < 0) return null;

  const ratio = servingAmount / sourceAmount;
  const scaled = { servingAmount, servingUnit };
  for (const name of ['calories', 'protein', 'carbs', 'fat', 'fiber']) {
    const value = nutrients[name];
    if (value === null || value === undefined) {
      if (name === 'calories') return null;
      scaled[name] = null;
      continue;
    }
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
    scaled[name] = name === 'calories'
      ? Math.round(value * ratio)
      : Number((value * ratio).toFixed(1));
  }
  if (servingUnit === 'g') scaled.grams = servingAmount;
  return scaled;
}

function isEnergyConsistent(nutrients) {
  const macroCalories = (nutrients.protein === null ? 0 : nutrients.protein * 4)
    + (nutrients.carbs === null ? 0 : nutrients.carbs * 4)
    + (nutrients.fat === null ? 0 : nutrients.fat * 9)
    + (nutrients.fiber === null ? 0 : nutrients.fiber * 2);
  const availableMacros = ['protein', 'carbs', 'fat', 'fiber']
    .some((name) => typeof nutrients[name] === 'number');
  if (!availableMacros) return false;
  return Math.abs(nutrients.calories - macroCalories) <= Math.max(15, nutrients.calories * 0.35);
}

function parseNutritionNumber(value) {
  if ((typeof value !== 'number' && typeof value !== 'string')
    || (typeof value === 'string' && value.trim() === '')) return NaN;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : NaN;
}

function parseServingSize(value) {
  const match = typeof value === 'string'
    ? value.trim().match(/^(\d+(?:[.,]\d+)?)\s*(g|gram|grams|ml|l)$/i)
    : null;
  if (!match) return null;
  const amount = Number(match[1].replace(',', '.'));
  const unit = /^l$/i.test(match[2]) ? 'ml' : /^g/i.test(match[2]) ? 'g' : 'ml';
  return Number.isFinite(amount) && amount > 0
    ? { amount: unit === 'ml' && /^l$/i.test(match[2]) ? amount * 1000 : amount, unit }
    : null;
}

function getProductNutrients(product, servingUnit = 'g') {
  const data = product?.nutriments;
  if (!data || product.nutrition_data !== 'on' || !/^\d+$/.test(String(product.code || ''))) return null;
  const basis = parseServingSize(product.nutrition_data_per || '100 g');
  if (basis?.amount === 100 && basis.unit === servingUnit) {
    const suffix = servingUnit === 'ml' ? '_100ml' : '_100g';
    const nutrients = {
      calories: parseNutritionNumber(data[`energy-kcal${suffix}`]),
      protein: parseNutritionNumber(data[`proteins${suffix}`]),
      carbs: parseNutritionNumber(data[`carbohydrates${suffix}`]),
      fat: parseNutritionNumber(data[`fat${suffix}`]),
      fiber: parseNutritionNumber(data[`fiber${suffix}`])
    }
    if (Number.isFinite(nutrients.calories)) {
      for (const name of ['protein', 'carbs', 'fat', 'fiber']) {
        if (!Number.isFinite(nutrients[name]) || nutrients[name] < 0) nutrients[name] = null;
      }
      return isEnergyConsistent(nutrients)
        ? { nutrients, sourceBasis: `per 100 ${servingUnit}`, sourceAmount: 100 }
        : null;
    }
  }

  const servingSize = parseServingSize(product.serving_size);
  if (!servingSize || servingSize.unit !== servingUnit) return null;
  const servingValues = {
    calories: parseNutritionNumber(data['energy-kcal_serving']),
    protein: parseNutritionNumber(data.proteins_serving),
    carbs: parseNutritionNumber(data.carbohydrates_serving),
    fat: parseNutritionNumber(data.fat_serving),
    fiber: parseNutritionNumber(data.fiber_serving)
  };
  if (!Number.isFinite(servingValues.calories)) return null;
  for (const name of ['protein', 'carbs', 'fat', 'fiber']) {
    if (!Number.isFinite(servingValues[name]) || servingValues[name] < 0) servingValues[name] = null;
  }
  if (!isEnergyConsistent(servingValues)) return null;
  return {
    nutrients: servingValues,
    sourceBasis: `per ${servingSize.amount} ${servingSize.unit} serving`,
    sourceAmount: servingSize.amount
  };
}

async function getOpenFoodFactsOptions(food, servingAmount, servingUnit, fetchImpl) {
  const searchNames = [...new Set([food.productLabel, food.name]
    .filter((name) => typeof name === 'string' && name.trim())
    .map((name) => name.trim()))];
  const matches = new Map();
  for (const searchName of searchNames) {
    const url = new URL(OPEN_FOOD_FACTS_API);
    url.searchParams.set('search_terms', searchName);
    url.searchParams.set('search_simple', '1');
    url.searchParams.set('action', 'process');
    url.searchParams.set('json', '1');
    url.searchParams.set('page_size', '30');
    url.searchParams.set('fields', 'code,product_name,brands,quantity,serving_size,nutrition_data,nutrition_data_per,nutriments');
    const payload = await fetchJson(url.toString(), fetchImpl, {
      'User-Agent': 'FitAI/1.0 (nutrition lookup)'
    });
    if (!Array.isArray(payload?.products)) throw createSourceError('Open Food Facts');

    payload.products.forEach((product) => {
      const productName = typeof product.product_name === 'string' ? product.product_name.trim() : '';
      const brands = typeof product.brands === 'string' ? product.brands.trim() : '';
      const score = Math.max(
        openFoodFactsMatchScore(searchName, productName),
        openFoodFactsMatchScore(searchName, `${brands} ${productName}`)
      );
      const productNutrition = getProductNutrients(product, servingUnit);
      if (score < 0.75 || !productName || !productNutrition) return;
      const quantity = typeof product.quantity === 'string' ? product.quantity.trim() : '';
      const servingNutrients = normalizeNutrients(
        productNutrition.nutrients,
        servingAmount,
        servingUnit,
        productNutrition.sourceAmount
      );
      const option = {
        id: `off:${product.code}`,
        name: [brands, productName, quantity].filter(Boolean).join(' — '),
        displayName: [brands, productName, quantity].filter(Boolean).join(' — '),
        source: 'Open Food Facts (product label database)',
        sourceUrl: `https://world.openfoodfacts.org/product/${encodeURIComponent(product.code)}`,
        sourceBasis: productNutrition.sourceBasis,
        confidence: food.confidence,
        matchScore: score,
        ...servingNutrients
      };
      const existing = matches.get(option.id);
      if (!existing || option.matchScore > existing.matchScore) matches.set(option.id, option);
    });
    if (matches.size) break;
  }

  return [...matches.values()]
    .sort((left, right) => right.matchScore - left.matchScore)
    .slice(0, 5);
}

function getFoodDataCentralNutrients(food) {
  const nutrients = Array.isArray(food?.foodNutrients) ? food.foodNutrients : [];
  const values = new Map(nutrients.map((nutrient) => [
    Number(nutrient.nutrientId),
    parseNutritionNumber(nutrient.value)
  ]));
  const calories = values.get(1008) ?? values.get(2047) ?? values.get(2048);
  if (!Number.isFinite(calories) || calories < 0) return null;
  const nutrientValue = (id) => {
    const value = values.get(id);
    return Number.isFinite(value) && value >= 0 ? value : null;
  };
  const normalized = {
    calories,
    protein: nutrientValue(1003),
    carbs: nutrientValue(1005),
    fat: nutrientValue(1004),
    fiber: nutrientValue(1079)
  };
  return isEnergyConsistent(normalized) ? normalized : null;
}

async function getFoodDataCentralOptions(food, servingAmount, fetchImpl, apiKey) {
  const searchNames = [...new Set([food.name, food.displayName]
    .filter((name) => typeof name === 'string' && name.trim())
    .map((name) => name.trim()))];
  const searchResults = await Promise.allSettled(searchNames.map(async (searchName) => {
    const url = new URL(FOOD_DATA_CENTRAL_API);
    url.searchParams.set('query', searchName);
    url.searchParams.set('api_key', apiKey);
    url.searchParams.set('pageSize', '20');
    ['Foundation', 'SR Legacy', 'Survey (FNDDS)'].forEach((dataType) =>
      url.searchParams.append('dataType', dataType));
    return fetchJson(url.toString(), fetchImpl);
  }));
  const failedSearch = searchResults.find((result) => result.status === 'rejected');
  const successfulPayloads = searchResults
    .filter((result) => result.status === 'fulfilled')
    .map((result) => result.value);
  if (!successfulPayloads.length) throw failedSearch.reason;
  if (successfulPayloads.some((payload) => !Array.isArray(payload?.foods))) {
    throw createSourceError('USDA FoodData Central');
  }
  const uniqueFoods = [...new Map(successfulPayloads.flatMap((payload) => payload.foods)
    .filter((item) => Number.isInteger(Number(item.fdcId)) && Number(item.fdcId) > 0)
    .map((item) => [String(item.fdcId), item])).values()];

  return uniqueFoods.map((item) => {
    const name = typeof item.description === 'string' ? item.description.trim() : '';
    const score = Math.max(
      matchScore(food.name, name),
      matchScore(food.displayName, name)
    );
    const nutrients = getFoodDataCentralNutrients(item);
    if (!name || score < 0.75 || !nutrients) return null;
    return {
      id: `fdc:${item.fdcId}`,
      name,
      displayName: name,
      source: 'USDA FoodData Central',
      sourceUrl: `https://fdc.nal.usda.gov/food/${encodeURIComponent(item.fdcId)}`,
      sourceBasis: 'per 100 g',
      confidence: food.confidence,
      matchScore: score,
      dataType: typeof item.dataType === 'string' ? item.dataType : '',
      ...normalizeNutrients(nutrients, servingAmount, 'g', 100)
    };
  }).filter(Boolean).sort((left, right) => right.matchScore - left.matchScore).slice(0, 5);
}

async function findVerifiedNutrition(foodCandidates, serving, fetchImpl = fetch, foodDataCentralApiKey = '') {
  const servingAmount = typeof serving === 'number' ? serving : serving?.amount;
  const servingUnit = typeof serving === 'number' ? 'g' : serving?.unit;
  const packagedProduct = foodCandidates.some((food) => Boolean(food.productLabel?.trim()));
  if (!Number.isFinite(servingAmount) || servingAmount < 1 || servingAmount > 2000
    || !['g', 'ml'].includes(servingUnit)) {
    const error = new Error('Khẩu phần phải nằm trong khoảng 1–2.000 g hoặc ml.');
    error.statusCode = 422;
    throw error;
  }
  const allOptions = [];
  const sourceResults = await Promise.all(foodCandidates.map(async (food) => ({
    food,
    results: await Promise.all([
      Promise.allSettled([
        getOpenFoodFactsOptions(food, servingAmount, servingUnit, fetchImpl)
      ]).then(([result]) => result),
      foodDataCentralApiKey && servingUnit === 'g' && !packagedProduct
        ? Promise.allSettled([
          getFoodDataCentralOptions(food, servingAmount, fetchImpl, foodDataCentralApiKey)
        ]).then(([result]) => result)
        : Promise.resolve({ status: 'not-applicable' })
    ])
  })));
  const sourceStatus = {
    openFoodFacts: { applicable: true, available: false, error: '' },
    foodDataCentral: {
      applicable: Boolean(foodDataCentralApiKey)
        && servingUnit === 'g'
        && !packagedProduct,
      available: false,
      error: ''
    }
  };
  sourceResults.forEach(({ food, results }) => {
    results.forEach((result, index) => {
      const source = index === 0 ? 'openFoodFacts' : 'foodDataCentral';
      if (result.status === 'not-applicable') return;
      if (result.status === 'fulfilled') {
        sourceStatus[source].available = true;
        allOptions.push(...result.value.map((option) => ({
          ...option,
          recognizedFoodName: food.name,
          recognizedFoodDisplayName: food.displayName || food.name
        })));
      } else {
        sourceStatus[source].error = source === 'openFoodFacts'
          ? 'Open Food Facts is temporarily unavailable.'
          : 'USDA FoodData Central is temporarily unavailable.';
      }
    });
  });
  if (sourceStatus.foodDataCentral.error) {
    console.error('USDA FoodData Central lookup failed.');
  }

  const uniqueOptions = [...new Map(allOptions.map((option) => [option.id, option])).values()]
    .sort((left, right) => {
      const completeness = (option) => ['protein', 'carbs', 'fat', 'fiber']
        .filter((name) => option[name] !== null).length;
      return (right.matchScore - left.matchScore) || (completeness(right) - completeness(left));
    })
    .slice(0, 8);
  return { options: uniqueOptions, sourceStatus };
}

module.exports = {
  findVerifiedNutrition,
  getFoodDataCentralNutrients,
  getFoodDataCentralOptions,
  getProductNutrients,
  isEnergyConsistent,
  matchScore,
  normalizeNutrients,
  parseServingSize,
  parseNutritionNumber
};
