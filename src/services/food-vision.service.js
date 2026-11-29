const GEMINI_API_ROOT = 'https://generativelanguage.googleapis.com/v1beta/models';
const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const { findVerifiedNutrition } = require('./nutrition-data.service');
const YOLO_OBJECT_LABELS = new Set([
  'bottle', 'wine glass', 'cup', 'banana', 'apple', 'sandwich',
  'orange', 'broccoli', 'carrot', 'hot dog', 'pizza', 'donut', 'cake'
]);

function validateImageDataUrl(imageDataUrl) {
  if (typeof imageDataUrl !== 'string') return { valid: false, error: 'A meal image is required.' };
  const match = imageDataUrl.match(/^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/i);
  if (!match || !ALLOWED_IMAGE_TYPES.has(match[1].toLowerCase())) {
    return { valid: false, error: 'Use a JPEG, PNG, WebP, or GIF image.' };
  }
  const bytes = Math.floor(match[2].length * 3 / 4);
  if (bytes > MAX_IMAGE_BYTES) return { valid: false, error: 'The image must be 5 MB or smaller.' };
  return { valid: true, bytes };
}

function extractOutputText(payload) {
  return payload.candidates?.[0]?.content?.parts
    ?.map((part) => part.text || '')
    .join('') || '';
}

function validateServingGrams(value) {
  const grams = typeof value === 'number' ? value : NaN;
  if (!Number.isFinite(grams) || grams < 1 || grams > 2000) {
    const error = new Error('Khẩu phần phải nằm trong khoảng 1–2.000 gram.');
    error.statusCode = 422;
    throw error;
  }
  return grams;
}

function validateServingAmount(value, unit = 'g') {
  const amount = typeof value === 'number' ? value : NaN;
  if (!Number.isFinite(amount) || amount < 1 || amount > 2000 || !['g', 'ml'].includes(unit)) {
    const error = new Error('Khẩu phần phải nằm trong khoảng 1–2.000 g hoặc ml.');
    error.statusCode = 422;
    throw error;
  }
  return { amount, unit };
}

function validateObjectCounts(value, detectionUsed = false) {
  if (typeof detectionUsed !== 'boolean') {
    const error = new Error('Dữ liệu nhận diện YOLO không hợp lệ.');
    error.statusCode = 422;
    throw error;
  }
  if (!detectionUsed) {
    if (value !== undefined && (!Array.isArray(value) || value.length > 0)) {
      const error = new Error('Không được gửi số lượng vật thể khi chưa xác nhận nhận diện YOLO.');
      error.statusCode = 422;
      throw error;
    }
    return [];
  }
  if (!Array.isArray(value) || value.length > YOLO_OBJECT_LABELS.size) {
    const error = new Error('Danh sách số lượng YOLO không hợp lệ.');
    error.statusCode = 422;
    throw error;
  }
  const seen = new Set();
  return value.map((entry) => {
    const label = typeof entry?.label === 'string' ? entry.label : '';
    const count = entry?.count;
    if (!YOLO_OBJECT_LABELS.has(label) || seen.has(label)
      || !Number.isInteger(count) || count < 0 || count > 100) {
      const error = new Error('Số lượng vật thể YOLO phải là số nguyên từ 0 đến 100 cho nhãn được hỗ trợ.');
      error.statusCode = 422;
      throw error;
    }
    seen.add(label);
    return { label, count };
  });
}

function normalizeBeverageCounts(value) {
  const allowedContainers = new Set(['can', 'bottle', 'cup', 'glass']);
  if (!Array.isArray(value) || value.length > allowedContainers.size) throw new Error('invalid');
  const seen = new Set();
  return value.map((entry) => {
    const container = typeof entry?.container === 'string' ? entry.container : '';
    const count = entry?.count;
    if (!allowedContainers.has(container) || seen.has(container)
      || !Number.isInteger(count) || count < 1 || count > 100) {
      throw new Error('invalid');
    }
    seen.add(container);
    return { container, count };
  });
}

function normalizeRecognitionResult(result) {
  if (!result || typeof result !== 'object' || typeof result.isFood !== 'boolean') throw new Error('invalid');
  const beverageCounts = normalizeBeverageCounts(result.beverageCounts);
  const candidates = result.isFood && Array.isArray(result.candidates)
    ? result.candidates.map((candidate) => ({
      name: typeof candidate?.name === 'string' ? candidate.name.trim().slice(0, 80) : '',
      displayName: typeof candidate?.displayName === 'string'
        ? candidate.displayName.trim().slice(0, 80)
        : '',
      productLabel: typeof candidate?.productLabel === 'string'
        ? candidate.productLabel.trim().slice(0, 120)
        : '',
      preparation: typeof candidate?.preparation === 'string' ? candidate.preparation.trim().slice(0, 60) : 'unknown',
      confidence: typeof candidate?.confidence === 'number' ? candidate.confidence : NaN
    })).filter((candidate) => candidate.name
      && Number.isFinite(candidate.confidence)
      && candidate.confidence >= 0
      && candidate.confidence <= 1)
      .map((candidate) => ({
        ...candidate,
        displayName: candidate.displayName || candidate.name
      }))
      .slice(0, 3)
    : [];
  const topConfidence = candidates.length ? Math.max(...candidates.map((candidate) => candidate.confidence)) : 0;
  return {
    isFood: result.isFood,
    candidates,
    beverageCounts,
    confidenceLevel: topConfidence >= 0.8 ? 'high' : topConfidence >= 0.55 ? 'medium' : 'low',
    requiresConfirmation: true
  };
}

async function confirmOpenFoodFactsProduct({
  imageDataUrl,
  products,
  apiKey,
  model,
  fetchImpl
}) {
  const productChoices = products.map(({ id, name, recognizedProductLabel }) => ({
    id,
    productName: name,
    visibleLabelReadByGemini: recognizedProductLabel || ''
  }));
  const schema = {
    type: 'object',
    properties: {
      matchedProductId: {
        type: 'string',
        enum: [...products.map(({ id }) => id), ''],
        description: 'Exact ID of the one Open Food Facts product that matches the image, or empty string if none match.'
      }
    },
    required: ['matchedProductId'],
    additionalProperties: false
  };
  const response = await fetchImpl(`${GEMINI_API_ROOT}/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: {
      'x-goog-api-key': apiKey,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      contents: [{
        parts: [
          {
            text: `Compare the visible item and any readable package text in this image with these product names returned by Open Food Facts: ${JSON.stringify(productChoices)}. Select one exact candidate ID only if both its product identity and visible packaging/food clearly match the image. Do not select based on a shared generic word alone. If the image does not clearly match any candidate, return an empty matchedProductId. Do not return or estimate any nutrition values.`
          },
          {
            inline_data: {
              mime_type: imageDataUrl.slice(5, imageDataUrl.indexOf(';')),
              data: imageDataUrl.slice(imageDataUrl.indexOf(',') + 1)
            }
          }
        ]
      }],
      generationConfig: {
        temperature: 0,
        responseMimeType: 'application/json',
        responseJsonSchema: schema
      }
    }),
    signal: AbortSignal.timeout(30000)
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    console.error('Gemini product confirmation failed:', { status: response.status });
    const error = new Error(response.status === 429
      ? 'Gemini đang giới hạn số lần xác nhận sản phẩm. Hãy đợi một lúc rồi thử lại.'
      : 'Gemini hiện không thể xác nhận sản phẩm từ ảnh. Hãy thử lại hoặc nhập dữ liệu thủ công.');
    error.statusCode = response.status === 429 ? 429 : 502;
    throw error;
  }
  try {
    const result = JSON.parse(extractOutputText(payload));
    return products.find(({ id }) => id === result.matchedProductId) || null;
  } catch {
    const error = new Error('Gemini chưa xác nhận được sản phẩm Open Food Facts. Hãy thử lại hoặc nhập dữ liệu thủ công.');
    error.statusCode = 502;
    throw error;
  }
}

async function recognizeFood({
  imageDataUrl,
  servingGrams = 100,
  servingAmount,
  servingUnit = 'g',
  objectDetectionUsed = false,
  objectCounts,
  apiKey,
  model,
  foodDataCentralApiKey = '',
  fetchImpl = fetch,
  nutritionFetchImpl = fetch
}) {
  const validation = validateImageDataUrl(imageDataUrl);
  if (!validation.valid) {
    const error = new Error(validation.error);
    error.statusCode = 422;
    throw error;
  }
  const portion = validateServingAmount(servingAmount === undefined ? servingGrams : servingAmount, servingUnit);
  const reviewedObjectCounts = validateObjectCounts(objectCounts, objectDetectionUsed);
  if (!apiKey) {
    const error = new Error('Nhận diện ảnh chưa được cấu hình. Hãy kiểm tra GEMINI_API_KEY trên máy chủ.');
    error.statusCode = 503;
    throw error;
  }

  const schema = {
    type: 'object',
    properties: {
      isFood: { type: 'boolean' },
      beverageCounts: {
        type: 'array',
        maxItems: 4,
        items: {
          type: 'object',
          properties: {
            container: { type: 'string', enum: ['can', 'bottle', 'cup', 'glass'] },
            count: { type: 'integer', minimum: 1, maximum: 100 }
          },
          required: ['container', 'count'],
          additionalProperties: false
        }
      },
      candidates: {
        type: 'array',
        maxItems: 3,
        items: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Canonical English or original-language dish name for database lookup.' },
            displayName: { type: 'string', description: 'A natural, concise Vietnamese food name, always written in Vietnamese regardless of the user interface language.' },
            productLabel: { type: 'string', description: 'Exact readable brand/product name copied from visible packaging, or an empty string when no packaging label is visible.' },
            preparation: { type: 'string', description: 'Visible cooking method or unknown.' },
            confidence: { type: 'number', minimum: 0, maximum: 1 }
          },
          required: ['name', 'displayName', 'productLabel', 'preparation', 'confidence'],
          additionalProperties: false
        }
      },
    },
    required: ['isFood', 'beverageCounts', 'candidates'],
    additionalProperties: false
  };

  const response = await fetchImpl(`${GEMINI_API_ROOT}/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: {
      'x-goog-api-key': apiKey,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      contents: [{
        parts: [
          {
            text: `Recognize the actual food visible in the image from any country or cuisine; do not default to Vietnamese dishes or infer a dish from the user's language. If a package or product label is visible, carefully read its exact brand/product wording and use that as strong evidence to identify the packaged food; copy the readable product wording into productLabel without translating, completing, or guessing obscured text. If no readable package label is visible, return an empty productLabel. Do not replace a clearly readable packaged-food name with a guessed recipe or unrelated dish. In name, return the concise canonical English/original-language food name for database lookup (for a packaged food, include the food type, not just the brand). ALWAYS return a natural Vietnamese food name in displayName, even when the interface is in English. For example, fried chicken must have displayName "Gà rán" (or "Gà chiên"), not an English-only name. Give up to three alternatives only when they are genuinely plausible from visible evidence; do not suggest unrelated dishes (for example, do not suggest rice dishes for a photo showing only breaded fried chicken). Rank the best visual match first and lower confidence when uncertain. Do not estimate, infer, or return calories or nutrients; another service will look up source records and will report no data when no suitable record exists. Do not infer portion weight from the image: the user supplied ${portion.amount} ${portion.unit}. Independently count clearly visible beverage containers in the image and return counts by container type (can, bottle, cup, or glass), including cans. The COCO YOLO model has no can label and may mislabel cans as bottles or miss them; do not copy YOLO bottle counts. Visually recount the containers from the image, avoid double-counting overlapping containers, and do not treat these visual counts as proof of product brand, container contents, or nutrition. ${objectDetectionUsed
              ? `The user-reviewed on-device YOLOv8 COCO counts are: ${reviewedObjectCounts.map(({ label, count }) => `${label}: ${count}`).join(', ') || 'no supported objects'}. Use food-object counts only as approximate assistance; independently count beverage containers from the image.`
              : 'No YOLO object counts were provided; analyze the image and count visible beverage containers directly.'}`
          },
          {
            inline_data: {
              mime_type: imageDataUrl.slice(5, imageDataUrl.indexOf(';')),
              data: imageDataUrl.slice(imageDataUrl.indexOf(',') + 1)
            }
          }
        ]
      }],
      generationConfig: {
        temperature: 0,
        responseMimeType: 'application/json',
        responseJsonSchema: schema
      }
    }),
    signal: AbortSignal.timeout(30000)
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const messages = {
      400: 'Gemini từ chối yêu cầu nhận diện (400). Kiểm tra GEMINI_VISION_MODEL và định dạng yêu cầu trên máy chủ.',
      401: 'Gemini không chấp nhận API key. Kiểm tra GEMINI_API_KEY trên máy chủ.',
      403: 'API key chưa có quyền dùng Gemini API. Kiểm tra quyền và giới hạn API key trong Google AI Studio/Google Cloud.',
      404: 'Không tìm thấy model Gemini đã cấu hình. Kiểm tra GEMINI_VISION_MODEL trên máy chủ.',
      429: 'Gemini đang giới hạn số lần phân tích. Hãy đợi một lúc rồi thử lại.'
    };
    console.error('Gemini Vision request failed:', { status: response.status });
    const error = new Error(messages[response.status]
      || 'Gemini hiện tạm thời không khả dụng. Hãy thử ảnh khác hoặc thử lại sau.');
    error.statusCode = response.status === 429 ? 429 : 502;
    throw error;
  }

  const outputText = extractOutputText(payload);
  if (!outputText) {
    const error = new Error('AI could not produce a food suggestion for this image.');
    error.statusCode = 422;
    throw error;
  }
  let recognition;
  try {
    recognition = normalizeRecognitionResult(JSON.parse(outputText));
  } catch {
    const error = new Error('Gemini chưa nhận diện được món ăn. Hãy thử ảnh rõ hơn hoặc chọn ảnh khác.');
    error.statusCode = 502;
    throw error;
  }
  const nutrition = await findVerifiedNutrition(
    recognition.candidates,
    portion,
    nutritionFetchImpl,
    foodDataCentralApiKey
  );
  const openFoodFactsOptions = nutrition.options.filter((option) =>
    option.source.startsWith('Open Food Facts'));
  let nutritionOptions = nutrition.options;
  const productConfirmation = {
    applicable: false,
    available: false,
    confirmed: false,
    error: ''
  };
  if (openFoodFactsOptions.length) {
    productConfirmation.applicable = true;
    let confirmedProduct = null;
    try {
      confirmedProduct = await confirmOpenFoodFactsProduct({
        imageDataUrl,
        products: openFoodFactsOptions,
        apiKey,
        model,
        fetchImpl
      });
      productConfirmation.available = true;
      productConfirmation.confirmed = Boolean(confirmedProduct);
      if (!confirmedProduct) {
        productConfirmation.error = 'Gemini did not confirm an Open Food Facts product match.';
      }
    } catch (error) {
      console.error('Open Food Facts product confirmation is unavailable; unconfirmed data was withheld.');
      productConfirmation.error = 'Gemini product confirmation is temporarily unavailable.';
    }
    nutritionOptions = confirmedProduct
      ? [{ ...confirmedProduct, productConfirmedByGemini: true }]
      : nutrition.options.filter((option) => !option.source.startsWith('Open Food Facts'));
  }
  return {
    ...recognition,
    recognizedFoods: recognition.candidates,
    candidates: nutritionOptions,
    nutritionSourceStatus: {
      ...nutrition.sourceStatus,
      productConfirmation
    }
  };
}

module.exports = {
  extractOutputText,
  confirmOpenFoodFactsProduct,
  normalizeBeverageCounts,
  normalizeRecognitionResult,
  recognizeFood,
  validateObjectCounts,
  validateImageDataUrl,
  validateServingGrams,
  validateServingAmount
};
