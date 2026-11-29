const test = require('node:test');
const assert = require('node:assert/strict');
const {
  extractOutputText,
  normalizeBeverageCounts,
  normalizeRecognitionResult,
  confirmOpenFoodFactsProduct,
  recognizeFood,
  validateImageDataUrl,
  validateObjectCounts,
  validateServingGrams,
  validateServingAmount
} = require('../src/services/food-vision.service');

const tinyJpeg = 'data:image/jpeg;base64,/9j/2Q==';

test('food vision accepts supported data URLs and rejects unsafe input', () => {
  assert.equal(validateImageDataUrl(tinyJpeg).valid, true);
  assert.equal(validateImageDataUrl('data:text/html;base64,PGgxPng8L2gxPg==').valid, false);
  assert.equal(validateImageDataUrl('https://example.com/image.jpg').valid, false);
});

test('food vision requires a server-side Gemini API key', async () => {
  await assert.rejects(
    recognizeFood({ imageDataUrl: tinyJpeg, apiKey: '', model: 'gemini-3.6-flash' }),
    (error) => error.statusCode === 503 && /GEMINI_API_KEY/.test(error.message)
  );
});

test('food vision sends image input and returns structured candidates', async () => {
  const expected = {
    isFood: true,
    beverageCounts: [{ container: 'can', count: 6 }],
    candidates: [{
      name: 'fried chicken',
      displayName: 'Gà chiên',
      productLabel: '',
      preparation: 'fried',
      confidence: 0.91
    }]
  };
  let request;
  const result = await recognizeFood({
    imageDataUrl: tinyJpeg,
    servingGrams: 150,
    objectDetectionUsed: true,
    objectCounts: [{ label: 'banana', count: 2 }, { label: 'cup', count: 1 }],
    apiKey: 'server-secret',
    model: 'gemini-3.6-flash',
    nutritionFetchImpl: async (url) => ({
      ok: true,
      json: async () => (url.includes('canadian-nutrient-file/food/')
        ? []
        : { products: [] })
    }),
    fetchImpl: async (url, options) => {
      request = { url, options };
      return {
        ok: true,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: JSON.stringify(expected) }] } }]
        })
      };
    }
  });

  test('Gemini confirms an Open Food Facts product against the image before nutrition is returned', async () => {
    const requests = [];
    const result = await recognizeFood({
      imageDataUrl: tinyJpeg,
      servingGrams: 100,
      apiKey: 'server-secret',
      model: 'gemini-3.6-flash',
      fetchImpl: async (url, options) => {
        requests.push({ url, options });
        const requestBody = JSON.parse(options.body);
        if (requests.length === 1) {
          return {
            ok: true,
            json: async () => ({
              candidates: [{
                content: {
                  parts: [{
                    text: JSON.stringify({
                      isFood: true,
                      beverageCounts: [],
                      candidates: [{
                        name: 'onion ring potato crisps',
                        displayName: 'Khoai tây lát vị hành',
                        productLabel: 'FRIED ONION RING POTATO CRISPS, FRIED ONION',
                        preparation: 'fried',
                        confidence: 0.94
                      }]
                    })
                  }]
                }
              }]
            })
          };
        }
        assert.match(requestBody.contents[0].parts[0].text, /Open Food Facts/);
        assert.match(requestBody.contents[0].parts[0].text, /FRIED ONION RING POTATO CRISPS/);
        assert.doesNotMatch(requestBody.contents[0].parts[0].text, /calories|protein|carbs|fat|fiber/i);
        return {
          ok: true,
          json: async () => ({
            candidates: [{
              content: { parts: [{ text: JSON.stringify({ matchedProductId: 'off:1009' }) }] }
            }]
          })
        };
      },
      nutritionFetchImpl: async (url) => {
        const requestUrl = new URL(url);
        assert.match(requestUrl.searchParams.get('search_terms'), /FRIED ONION RING POTATO CRISPS/);
        return {
          ok: true,
          json: async () => ({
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
          })
        };
      }
    });

    assert.equal(requests.length, 2);
    assert.equal(result.candidates.length, 1);
    assert.equal(result.candidates[0].id, 'off:1009');
    assert.equal(result.candidates[0].calories, 500);
    assert.equal(result.candidates[0].productConfirmedByGemini, true);
  });

  test('Gemini product confirmation accepts only IDs from the Open Food Facts result list', async () => {
    const result = await confirmOpenFoodFactsProduct({
      imageDataUrl: tinyJpeg,
      products: [{ id: 'off:1009', name: 'FRIED ONION RING POTATO CRISPS' }],
      apiKey: 'server-secret',
      model: 'gemini-3.6-flash',
      fetchImpl: async (url, options) => {
        const request = JSON.parse(options.body);
        assert.deepEqual(
          request.generationConfig.responseJsonSchema.properties.matchedProductId.enum,
          ['off:1009', '']
        );
        return {
          ok: true,
          json: async () => ({
            candidates: [{
              content: { parts: [{ text: JSON.stringify({ matchedProductId: 'off:unknown' }) }] }
            }]
          })
        };
      }
    });

    assert.equal(result, null);
  });

  test('unconfirmed Open Food Facts data is withheld while the recognized name stays available', async () => {
    let geminiRequests = 0;
    const result = await recognizeFood({
      imageDataUrl: tinyJpeg,
      servingGrams: 100,
      apiKey: 'server-secret',
      model: 'gemini-3.6-flash',
      fetchImpl: async () => {
        geminiRequests += 1;
        return {
          ok: true,
          json: async () => ({
            candidates: [{
              content: {
                parts: [{
                  text: JSON.stringify(geminiRequests === 1
                    ? {
                      isFood: true,
                      beverageCounts: [],
                      candidates: [{
                        name: 'onion rings',
                        displayName: 'Hành tây chiên vòng',
                        productLabel: 'ONION RINGS',
                        preparation: 'fried',
                        confidence: 0.9
                      }]
                    }
                    : { matchedProductId: '' })
                }]
              }
            }]
          })
        };
      },
      nutritionFetchImpl: async () => ({
        ok: true,
        json: async () => ({
          products: [{
            code: '1010',
            product_name: 'ONION RINGS',
            nutrition_data: 'on',
            nutriments: {
              'energy-kcal_100g': 300,
              proteins_100g: 5,
              carbohydrates_100g: 30,
              fat_100g: 17,
              fiber_100g: 2
            }
          }]
        })
      })
    });

    assert.equal(geminiRequests, 2);
    assert.deepEqual(result.candidates, []);
    assert.equal(result.recognizedFoods[0].productLabel, 'ONION RINGS');
    assert.equal(result.nutritionSourceStatus.productConfirmation.confirmed, false);
  });

  test('a Gemini verification outage withholds the OFF data but preserves a manual-entry fallback', async () => {
    let geminiRequests = 0;
    const result = await recognizeFood({
      imageDataUrl: tinyJpeg,
      servingGrams: 100,
      apiKey: 'server-secret',
      model: 'gemini-3.6-flash',
      fetchImpl: async () => {
        geminiRequests += 1;
        if (geminiRequests === 2) throw new Error('network unavailable');
        return {
          ok: true,
          json: async () => ({
            candidates: [{
              content: {
                parts: [{
                  text: JSON.stringify({
                    isFood: true,
                    beverageCounts: [],
                    candidates: [{
                      name: 'onion rings',
                      displayName: 'Hành tây chiên vòng',
                      productLabel: 'ONION RINGS',
                      preparation: 'fried',
                      confidence: 0.9
                    }]
                  })
                }]
              }
            }]
          })
        };
      },
      nutritionFetchImpl: async () => ({
        ok: true,
        json: async () => ({
          products: [{
            code: '1011',
            product_name: 'ONION RINGS',
            nutrition_data: 'on',
            nutriments: {
              'energy-kcal_100g': 300,
              proteins_100g: 5,
              carbohydrates_100g: 30,
              fat_100g: 17,
              fiber_100g: 2
            }
          }]
        })
      })
    });

    assert.equal(geminiRequests, 2);
    assert.deepEqual(result.candidates, []);
    assert.match(result.nutritionSourceStatus.productConfirmation.error, /temporarily unavailable/i);
  });

  const body = JSON.parse(request.options.body);
  assert.equal(request.url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.6-flash:generateContent');
  assert.equal(request.options.headers['x-goog-api-key'], 'server-secret');
  assert.equal(body.contents[0].parts[1].inline_data.mime_type, 'image/jpeg');
  assert.match(body.contents[0].parts[0].text, /any country or cuisine/);
  assert.match(body.contents[0].parts[0].text, /carefully read its exact brand\/product wording/);
  assert.match(body.contents[0].parts[0].text, /without translating, completing, or guessing obscured text/);
  assert.match(body.contents[0].parts[0].text, /ALWAYS return a natural Vietnamese food name in displayName/);
  assert.match(body.contents[0].parts[0].text, /fried chicken must have displayName "Gà rán"/);
  assert.match(body.contents[0].parts[0].text, /do not suggest rice dishes for a photo showing only breaded fried chicken/);
  assert.match(body.contents[0].parts[0].text, /user supplied 150 g/);
  assert.match(body.contents[0].parts[0].text, /Do not estimate, infer, or return calories or nutrients/);
  assert.match(body.contents[0].parts[0].text, /banana: 2, cup: 1/);
  assert.match(body.contents[0].parts[0].text, /including cans/);
  assert.match(body.contents[0].parts[0].text, /COCO YOLO model has no can label/);
  assert.match(body.contents[0].parts[0].text, /do not copy YOLO bottle counts/);
  assert.match(body.contents[0].parts[0].text, /proof of product brand/);
  assert.equal(body.generationConfig.temperature, 0);
  assert.equal(body.generationConfig.responseMimeType, 'application/json');
  assert.deepEqual(body.generationConfig.responseJsonSchema.required, [
    'isFood',
    'beverageCounts',
    'candidates'
  ]);
  assert.deepEqual(body.generationConfig.responseJsonSchema.properties.beverageCounts.items.properties.container.enum, [
    'can',
    'bottle',
    'cup',
    'glass'
  ]);
  assert.deepEqual(body.generationConfig.responseJsonSchema.properties.candidates.items.required, [
    'name',
    'displayName',
    'productLabel',
    'preparation',
    'confidence'
  ]);
  assert.deepEqual(result, {
    ...expected,
    recognizedFoods: expected.candidates,
    candidates: [],
    nutritionSourceStatus: {
      openFoodFacts: { applicable: true, available: true, error: '' },
      foodDataCentral: { applicable: false, available: false, error: '' },
      productConfirmation: { applicable: false, available: false, confirmed: false, error: '' }
    },
    confidenceLevel: 'high',
    requiresConfirmation: true
  });
});

test('beverage-only image can return visible container counts without food candidates', () => {
  assert.deepEqual(normalizeRecognitionResult({
    isFood: false,
    beverageCounts: [{ container: 'can', count: 6 }],
    candidates: [],
    note: 'Six cans are visible.'
  }), {
    isFood: false,
    beverageCounts: [{ container: 'can', count: 6 }],
    candidates: [],
    confidenceLevel: 'low',
    requiresConfirmation: true
  });
});

test('food recognition survives an Open Food Facts outage without returning nutrition', async () => {
  const result = await recognizeFood({
    imageDataUrl: tinyJpeg,
    apiKey: 'server-secret',
    model: 'gemini-3.6-flash',
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({
        candidates: [{
          content: {
            parts: [{
              text: JSON.stringify({
                isFood: true,
                beverageCounts: [],
                candidates: [{
                  name: 'fried chicken',
                  displayName: 'Gà rán',
                  preparation: 'fried',
                  confidence: 0.95
                }]
              })
            }]
          }
        }]
      })
    }),
    nutritionFetchImpl: async () => { throw new Error('network unavailable'); }
  });

  assert.equal(result.isFood, true);
  assert.equal(result.recognizedFoods[0].displayName, 'Gà rán');
  assert.deepEqual(result.candidates, []);
  assert.equal(result.nutritionSourceStatus.openFoodFacts.available, false);
  assert.match(result.nutritionSourceStatus.openFoodFacts.error, /temporarily unavailable/);
});

test('food vision reports actionable configuration failures without exposing provider details', async (t) => {
  const cases = [
    [400, /GEMINI_VISION_MODEL.*định dạng yêu cầu/],
    [401, /GEMINI_API_KEY/],
    [403, /quyền dùng Gemini API/],
    [404, /Không tìm thấy model Gemini/],
    [429, /đang giới hạn/]
  ];

  for (const [status, message] of cases) {
    await t.test(`HTTP ${status}`, async () => {
      await assert.rejects(
        recognizeFood({
          imageDataUrl: tinyJpeg,
          apiKey: 'server-secret',
          model: 'gemini-test',
          fetchImpl: async () => ({
            ok: false,
            status,
            json: async () => ({
              error: {
                status: 'PROVIDER_DETAIL_MUST_NOT_LEAK',
                message: 'provider detail must not be returned'
              }
            })
          })
        }),
        (error) => error.statusCode === (status === 429 ? 429 : 502)
          && message.test(error.message)
          && !error.message.includes('provider detail')
          && !error.message.includes('server-secret')
      );
    });
  }
});

test('output text extraction joins Gemini text parts', () => {
  assert.equal(extractOutputText({ candidates: [{ content: { parts: [{ text: '{' }, { text: '}' }] } }] }), '{}');
});

test('recognition results retain food names but ignore AI-generated nutrient values', () => {
  assert.deepEqual(normalizeRecognitionResult({
    isFood: true,
    beverageCounts: [{ container: 'can', count: 6 }],
    candidates: [
      {
        name: ' chicken ',
        displayName: ' Gà nướng ',
        preparation: ' grilled ',
        confidence: 0.64,
        calories: 9999,
        protein: 9999
      },
      { name: '', confidence: 0.9 },
      { name: 'rice', confidence: 4 }
    ],
    note: ' AI nutrition is 999 kcal. '
  }), {
    isFood: true,
    beverageCounts: [{ container: 'can', count: 6 }],
    candidates: [{
      name: 'chicken',
      displayName: 'Gà nướng',
      productLabel: '',
      preparation: 'grilled',
      confidence: 0.64
    }],
    confidenceLevel: 'medium',
    requiresConfirmation: true
  });
  assert.equal(normalizeRecognitionResult({
    isFood: true,
    beverageCounts: [],
    candidates: [{
      name: 'rice',
      productLabel: '  FRIED ONION RING POTATO CRISPS, FRIED ONION ',
      preparation: 'unknown',
      confidence: 0.7,
      calories: 130
    }]
  }).candidates[0].productLabel, 'FRIED ONION RING POTATO CRISPS, FRIED ONION');
  assert.doesNotThrow(() => normalizeRecognitionResult({
    isFood: true,
    beverageCounts: [],
    candidates: [],
    note: 'The food is visible, but uncertain.'
  }));
  assert.deepEqual(normalizeBeverageCounts([{ container: 'bottle', count: 2 }]), [
    { container: 'bottle', count: 2 }
  ]);
  for (const counts of [
    null,
    [{ container: 'can', count: 1.5 }],
    [{ container: 'can', count: 0 }],
    [{ container: 'can', count: 101 }],
    [{ container: 'can', count: 1 }, { container: 'can', count: 2 }],
    [{ container: 'carton', count: 1 }]
  ]) {
    assert.throws(() => normalizeBeverageCounts(counts), /invalid/);
  }
});

test('serving gram validation rejects non-numeric and out-of-range values', () => {
  assert.equal(validateServingGrams(250), 250);
  assert.deepEqual(validateServingAmount(250, 'ml'), { amount: 250, unit: 'ml' });
  for (const grams of [0, -1, 2001, NaN, Infinity, 'not-a-number']) {
    assert.throws(() => validateServingGrams(grams), (error) => error.statusCode === 422);
  }
  assert.throws(() => validateServingAmount(250, 'oz'), (error) => error.statusCode === 422);
});

test('YOLO object counts accept reviewed supported labels and reject untrusted input', () => {
  assert.deepEqual(validateObjectCounts([
    { label: 'banana', count: 10 },
    { label: 'cup', count: 1 }
  ], true), [
    { label: 'banana', count: 10 },
    { label: 'cup', count: 1 }
  ]);
  assert.deepEqual(validateObjectCounts([], true), []);
  assert.deepEqual(validateObjectCounts([], false), []);
  for (const [counts, used] of [
    [[{ label: 'Red Bull can', count: 10 }], true],
    [[{ label: 'bowl', count: 1 }], true],
    [[{ label: 'can', count: 1 }], true],
    [[{ label: 'banana', count: 1.5 }], true],
    [[{ label: 'banana', count: 101 }], true],
    [[{ label: 'banana', count: 1 }, { label: 'banana', count: 2 }], true],
    [[{ label: 'banana', count: 1 }], false],
    [[], 'true']
  ]) {
    assert.throws(() => validateObjectCounts(counts, used), (error) => error.statusCode === 422);
  }
});
