const test = require('node:test');
const assert = require('node:assert/strict');
const {
  findVerifiedNutrition,
  getProductNutrients,
  isEnergyConsistent,
  matchScore,
  normalizeNutrients
} = require('../src/services/nutrition-data.service');

function jsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload
  };
}

test('nutrition lookup uses Open Food Facts by default and does not invent generic values', async () => {
  const requestedUrls = [];
  const nutrition = await findVerifiedNutrition(
    [{ name: 'fried chicken', displayName: 'Gà chiên', confidence: 0.91 }],
    150,
    async (url) => {
      requestedUrls.push(url);
      return jsonResponse({ products: [] });
    }
  );

  assert.deepEqual(nutrition.options, []);
  assert.equal(requestedUrls.length, 1);
  assert.match(requestedUrls[0], /^https:\/\/world\.openfoodfacts\.org\//);
  assert.doesNotMatch(requestedUrls.join('\n'), /canada\.ca|canadian-nutrient-file/i);
  assert.equal(nutrition.sourceStatus.openFoodFacts.available, true);
  assert.deepEqual(Object.keys(nutrition.sourceStatus), ['openFoodFacts', 'foodDataCentral']);
  assert.equal(nutrition.sourceStatus.foodDataCentral.applicable, false);
});

test('Red Bull 250 ml uses the matching Open Food Facts serving values and preserves unknown fiber', async () => {
  const nutrition = await findVerifiedNutrition(
    [{ name: 'Red Bull Energy Drink', confidence: 0.98 }],
    { amount: 250, unit: 'ml' },
    async (url) => (url.includes('search.pl')
      ? jsonResponse({
        products: [{
          code: '9002490215408',
          product_name: 'Red Bull Energy Drink 250 ml',
          brands: 'Red Bull',
          quantity: '250 ml',
          serving_size: '250 ml',
          nutrition_data: 'on',
          nutrition_data_per: '100g',
          nutriments: {
            'energy-kcal_serving': 115,
            proteins_serving: 0,
            carbohydrates_serving: 27.5,
            fat_serving: 0
          }
        }]
      })
      : jsonResponse([]))
  );

  assert.equal(nutrition.options.length, 1);
  assert.equal(nutrition.options[0].recognizedFoodName, 'Red Bull Energy Drink');
  assert.deepEqual({
    calories: nutrition.options[0].calories,
    protein: nutrition.options[0].protein,
    carbs: nutrition.options[0].carbs,
    fat: nutrition.options[0].fat,
    fiber: nutrition.options[0].fiber,
    servingAmount: nutrition.options[0].servingAmount,
    servingUnit: nutrition.options[0].servingUnit,
    sourceBasis: nutrition.options[0].sourceBasis
  }, {
    calories: 115,
    protein: 0,
    carbs: 27.5,
    fat: 0,
    fiber: null,
    servingAmount: 250,
    servingUnit: 'ml',
    sourceBasis: 'per 250 ml serving'
  });
  assert.equal(nutrition.sourceStatus.openFoodFacts.available, true);
});

test('Open Food Facts excludes energy-inconsistent records and retains partial nutrient records', async () => {
  const payload = {
    products: [
      {
        code: '1001',
        product_name: 'Red Bull Energy Drink',
        brands: 'Red Bull',
        nutrition_data: 'on',
        nutriments: {
          'energy-kcal_100g': 463,
          proteins_100g: 0,
          carbohydrates_100g: 11,
          fat_100g: 0,
          fiber_100g: 0
        }
      },
      {
        code: '1002',
        product_name: 'Red Bull Energy Drink',
        brands: 'Red Bull',
        nutrition_data: 'on',
        nutriments: {
          'energy-kcal_100g': 46,
          proteins_100g: 0,
          carbohydrates_100g: 11,
          fat_100g: 0
        }
      },
      {
        code: '1003',
        product_name: 'Red Bull Energy Drink',
        brands: 'Red Bull',
        quantity: '250 ml',
        nutrition_data: 'on',
        nutriments: {
          'energy-kcal_100g': 46,
          proteins_100g: 0,
          carbohydrates_100g: 11,
          fat_100g: 0,
          fiber_100g: 0
        }
      },
      {
        code: '1004',
        product_name: 'Red Bull Energy Drink',
        brands: 'Red Bull',
        nutrition_data: 'on',
        nutrition_data_per: '100ml',
        nutriments: {
          'energy-kcal_100g': 46,
          proteins_100g: 0,
          carbohydrates_100g: 11,
          fat_100g: 0,
          fiber_100g: 0
        }
      }
    ]
  };
  const nutrition = await findVerifiedNutrition(
    [{ name: 'Red Bull Energy Drink', confidence: 0.98 }],
    250,
    async (url) => (url.includes('search.pl') ? jsonResponse(payload) : jsonResponse([]))
  );

  assert.deepEqual(nutrition.options.map(({ id }) => id), ['off:1003', 'off:1002']);
  const completeOption = nutrition.options.find(({ id }) => id === 'off:1003');
  assert.equal(completeOption.calories, 115);
  assert.equal(completeOption.carbs, 27.5);
  assert.equal(completeOption.fiber, 0);
  assert.equal(completeOption.grams, 250);
});

test('Open Food Facts lookup does not accept a mismatched or incomplete product as a match', async () => {
  const nutrition = await findVerifiedNutrition(
    [{ name: 'Red Bull Energy Drink', confidence: 0.9 }],
    100,
    async (url) => (url.includes('search.pl')
      ? jsonResponse({
        products: [
          {
            code: '1005',
            product_name: 'Red Bull flavored candy',
            nutrition_data: 'on',
            nutriments: {
              'energy-kcal_100g': 350,
              proteins_100g: 0,
              carbohydrates_100g: 80,
              fat_100g: 0,
              fiber_100g: 0
            }
          },
          {
            code: '1007',
            product_name: 'Red Bull Energy Water',
            brands: 'Red Bull',
            nutrition_data: 'on',
            nutriments: {
              'energy-kcal_100g': 46,
              proteins_100g: 0,
              carbohydrates_100g: 11,
              fat_100g: 0,
              fiber_100g: 0
            }
          }
        ]
      })
      : jsonResponse([]))
  );
  assert.deepEqual(nutrition.options, []);
});

test('Open Food Facts does not match a broad Gemini name to a more specific product', async () => {
  const nutrition = await findVerifiedNutrition(
    [{ name: 'fried onion', confidence: 0.9 }],
    100,
    async (url) => (url.includes('search.pl')
      ? jsonResponse({
        products: [
          {
            code: '1008',
            product_name: 'FRIED ONION RING POTATO CRISPS',
            brands: 'FRIED ONION',
            nutrition_data: 'on',
            nutriments: {
              'energy-kcal_100g': 500,
              proteins_100g: 5,
              carbohydrates_100g: 55,
              fat_100g: 28,
              fiber_100g: 4
            }
          }
        ]
      })
      : jsonResponse([]))
  );

  assert.deepEqual(nutrition.options, []);
});

test('Open Food Facts can find the exact product label read from the image', async () => {
  const searchNames = [];
  const requestedUrls = [];
  const nutrition = await findVerifiedNutrition(
    [{
      name: 'onion ring potato crisps',
      displayName: 'Khoai tây lát vị hành',
      productLabel: 'FRIED ONION RING POTATO CRISPS, FRIED ONION',
      confidence: 0.92
    }],
    100,
    async (url) => {
      requestedUrls.push(url);
      const requestUrl = new URL(url);
      searchNames.push(requestUrl.searchParams.get('search_terms'));
      return jsonResponse({
        products: [{
          code: '1009',
          product_name: 'FRIED ONION RING POTATO CRISPS',
          brands: 'FRIED ONION',
          nutrition_data: 'on',
          nutriments: {
            'energy-kcal_100g': 500,
            proteins_100g: 5,
            carbohydrates_100g: 55,
            fat_100g: 28,
            fiber_100g: 4
          }
        }]
      });
    },
    'test-api-key'
  );

  assert.deepEqual(searchNames, ['FRIED ONION RING POTATO CRISPS, FRIED ONION']);
  assert.equal(requestedUrls.some((url) => url.startsWith('https://api.nal.usda.gov/')), false);
  assert.equal(nutrition.options.length, 1);
  assert.equal(nutrition.options[0].id, 'off:1009');
  assert.equal(nutrition.options[0].calories, 500);
  assert.equal(nutrition.options[0].recognizedFoodDisplayName, 'Khoai tây lát vị hành');
  assert.equal(nutrition.sourceStatus.foodDataCentral.applicable, false);
});

test('nutrition lookup reports Open Food Facts failures without inventing a match', async () => {
  const available = await findVerifiedNutrition(
    [{ name: 'Red Bull Energy Drink', confidence: 0.9 }],
    100,
    async (url) => {
      assert.match(url, /^https:\/\/world\.openfoodfacts\.org\//);
      return jsonResponse({
        products: [{
          code: '1006',
          product_name: 'Red Bull Energy Drink',
          brands: 'Red Bull',
          nutrition_data: 'on',
          nutriments: {
            'energy-kcal_100g': 46,
            proteins_100g: 0,
            carbohydrates_100g: 11,
            fat_100g: 0,
            fiber_100g: 0
          }
        }]
      });
    }
  );
  assert.equal(available.options.length, 1);
  assert.equal(available.sourceStatus.openFoodFacts.available, true);

  const unavailable = await findVerifiedNutrition(
    [{ name: 'rice', confidence: 0.8 }],
    100,
    async () => { throw new Error('network'); }
  );

  assert.deepEqual(unavailable.options, []);
  assert.equal(unavailable.sourceStatus.openFoodFacts.available, false);
  assert.match(unavailable.sourceStatus.openFoodFacts.error, /temporarily unavailable/);
});

test('USDA FoodData Central returns matching generic foods scaled from 100 grams', async () => {
  const requestedUrls = [];
  const nutrition = await findVerifiedNutrition(
    [{ name: 'fried chicken', displayName: 'Gà rán', confidence: 0.9 }],
    { amount: 150, unit: 'g' },
    async (url) => {
      requestedUrls.push(new URL(url));
      if (url.startsWith('https://api.nal.usda.gov/fdc/v1/foods/search')) {
        return jsonResponse({
          foods: [{
            fdcId: 12345,
            description: 'Chicken, fried',
            dataType: 'SR Legacy',
            foodNutrients: [
              { nutrientId: 1008, value: 262 },
              { nutrientId: 1003, value: 26 },
              { nutrientId: 1005, value: 8 },
              { nutrientId: 1004, value: 14 },
              { nutrientId: 1079, value: 1 }
            ]
          }]
        });
      }
      return jsonResponse({ products: [] });
    },
    'test-api-key'
  );

  const option = nutrition.options.find(({ id }) => id === 'fdc:12345');
  assert.ok(option);
  assert.equal(option.source, 'USDA FoodData Central');
  assert.equal(option.sourceUrl, 'https://fdc.nal.usda.gov/food/12345');
  assert.equal(option.calories, 393);
  assert.equal(option.protein, 39);
  assert.equal(option.carbs, 12);
  assert.equal(option.fat, 21);
  assert.equal(option.servingAmount, 150);
  assert.equal(option.servingUnit, 'g');
  assert.equal(option.recognizedFoodDisplayName, 'Gà rán');
  assert.equal(nutrition.sourceStatus.foodDataCentral.available, true);
  const fdcRequest = requestedUrls.find(({ hostname }) => hostname === 'api.nal.usda.gov');
  assert.equal(fdcRequest.searchParams.get('api_key'), 'test-api-key');
  assert.deepEqual(fdcRequest.searchParams.getAll('dataType'), [
    'Foundation',
    'SR Legacy',
    'Survey (FNDDS)'
  ]);
});

test('USDA lookup errors are surfaced in source status while other providers still work', async () => {
  const nutrition = await findVerifiedNutrition(
    [{ name: 'fried chicken', displayName: 'Gà rán', confidence: 0.9 }],
    { amount: 100, unit: 'g' },
    async (url) => {
      if (url.startsWith('https://api.nal.usda.gov/')) throw new Error('network');
      return jsonResponse({ products: [] });
    },
    'test-api-key'
  );

  assert.deepEqual(nutrition.options, []);
  assert.equal(nutrition.sourceStatus.openFoodFacts.available, true);
  assert.equal(nutrition.sourceStatus.foodDataCentral.available, false);
  assert.match(nutrition.sourceStatus.foodDataCentral.error, /temporarily unavailable/);
});

test('USDA FoodData Central is not queried for milliliter portions', async () => {
  const requestedUrls = [];
  const nutrition = await findVerifiedNutrition(
    [{ name: 'energy drink', displayName: 'nước tăng lực', confidence: 0.9 }],
    { amount: 250, unit: 'ml' },
    async (url) => {
      requestedUrls.push(url);
      return jsonResponse({ products: [] });
    },
    'test-api-key'
  );

  assert.equal(requestedUrls.some((url) => url.startsWith('https://api.nal.usda.gov/')), false);
  assert.equal(nutrition.sourceStatus.foodDataCentral.applicable, false);
});

test('nutrient normalization preserves missing values and applies serving ratios', () => {
  assert.equal(normalizeNutrients({ calories: 100, protein: 10, carbs: 20, fat: 5, fiber: 2 }, 50).calories, 50);
  assert.equal(
    normalizeNutrients({ calories: 100, protein: 10, carbs: 20, fat: 5 }, 50).fiber,
    null
  );
  assert.equal(getProductNutrients({
    code: '123',
    nutrition_data: 'on',
    nutrition_data_per: '100g',
    nutriments: {
      'energy-kcal_100g': 46,
      proteins_100g: 0,
      carbohydrates_100g: 11,
      fat_100g: 0,
      fiber_100g: 0
    }
  }).nutrients.fiber, 0);
  assert.equal(isEnergyConsistent({
    calories: 463, protein: 0, carbs: 11, fat: 0, fiber: 0
  }), false);
  assert.equal(matchScore('fried chicken', 'Chicken fried'), 1);
  assert.equal(matchScore('red bull energy drink', 'Red Bull candy'), 0);
});
