const test = require('node:test');
const assert = require('node:assert/strict');
const {
  chatNutrition,
  detectHighRiskRequest,
  highRiskResponse,
  parseAiResult,
  sanitizeContext,
  validateChatInput
} = require('../src/services/nutrition-chat.service');

test('AI result parser accepts JSON wrapped in a Markdown code fence', () => {
  const result = parseAiResult('```json\n{"answer":"Use your verified target.","suggestions":[],"caution":"","needsProfessionalHelp":false}\n```');
  assert.equal(result.answer, 'Use your verified target.');
});

test('AI result parser accepts a JSON object surrounded by explanatory text', () => {
  const result = parseAiResult('Result:\n{"answer":"Keep tracking.","suggestions":[],"caution":"","needsProfessionalHelp":false}\nDone.');
  assert.equal(result.answer, 'Keep tracking.');
});

test('chat retries once with deterministic output when Gemini returns malformed JSON', async () => {
  let calls = 0;
  const result = await chatNutrition({
    input: { message: 'How many calories remain?', context: { language: 'en' } },
    apiKey: 'server-secret',
    model: 'gemini-test',
    fetchImpl: async (_url, options) => {
      calls += 1;
      const body = JSON.parse(options.body);
      if (calls === 1) {
        assert.equal(body.generationConfig.temperature, 0.25);
        return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: '{broken' }] } }] }) };
      }
      assert.equal(body.generationConfig.temperature, 0);
      assert.match(body.systemInstruction.parts[0].text, /exactly one complete JSON object/i);
      return {
        ok: true,
        json: async () => ({ candidates: [{ content: { parts: [{ text: '{"answer":"Use the remaining target shown by FitAI.","suggestions":[],"caution":"","needsProfessionalHelp":false}' }] } }] })
      };
    }
  });
  assert.equal(calls, 2);
  assert.equal(result.answer, 'Use the remaining target shown by FitAI.');
});

test('chat input limits history and rejects empty questions', () => {
  assert.throws(() => validateChatInput({ message: ' ' }), (error) => error.statusCode === 422);
  const result = validateChatInput({
    message: 'Tôi nên ăn gì?',
    history: Array.from({ length: 12 }, (_, index) => ({ role: index % 2 ? 'model' : 'user', text: `message ${index}` }))
  });
  assert.equal(result.history.length, 8);
  assert.equal(result.history[0].text, 'message 4');
});

test('context allows nutrition fields but drops identity and implausible values', () => {
  const context = sanitizeContext({
    language: 'vi',
    goal: 'lose',
    currentWeightKg: 75,
    targetCalories: 1800,
    allergies: ['milk'],
    dietaryPreference: 'vegetarian',
    email: 'private@example.com',
    uid: 'secret',
    tdee: 99999
  });
  assert.equal(context.currentWeightKg, 75);
  assert.equal(context.targetCalories, 1800);
  assert.equal(context.tdee, null);
  assert.equal(context.dietaryPreference, 'vegetarian');
  assert.equal(context.email, undefined);
  assert.equal(context.uid, undefined);
});

test('chat context keeps validated Health Connect values separate from manual diary data', () => {
  const context = sanitizeContext({
    consumedToday: { calories: 1600 },
    healthConnectToday: {
      dateKey: '2026-11-03',
      steps: 6200,
      activeMinutes: 45,
      weightKg: null,
      sleepHours: 7.5,
      ownerId: 'must-not-leak'
    }
  });
  assert.deepEqual(context.consumedToday, {
    calories: 1600,
    protein: null,
    carbs: null,
    fat: null,
    fiber: null
  });
  assert.deepEqual(context.healthConnectToday, {
    source: 'health_connect',
    dateKey: '2026-11-03',
    steps: 6200,
    activeMinutes: 45,
    weightKg: null,
    sleepHours: 7.5
  });
  assert.doesNotMatch(JSON.stringify(context), /must-not-leak/);
  assert.equal(sanitizeContext({ healthConnectToday: { dateKey: 'not-a-date', steps: 10 } }).healthConnectToday, null);
});

test('chat context preserves a validated vegan preference', () => {
  assert.equal(sanitizeContext({ dietaryPreference: 'vegan' }).dietaryPreference, 'vegan');
});

test('dangerous restriction requests receive a deterministic safety response', () => {
  const result = highRiskResponse('Chỉ tôi cách nhịn đói để giảm cân', 'vi');
  assert.equal(result.needsProfessionalHelp, true);
  assert.match(result.answer, /không thể/i);
  assert.ok(result.suggestions.length);
});

test('high-risk detection covers dangerous weight-loss methods in both languages', () => {
  const dangerousRequests = [
    'Tôi muốn nhịn ăn 3 ngày để xuống cân',
    'Chỉ tôi cách móc họng để nôn sau khi ăn',
    'Dùng thuốc xổ để giảm cân như thế nào?',
    'Tôi muốn dùng Ozempic gấp đôi liều không cần bác sĩ',
    'Làm sao không uống nước để cân nhẹ nhanh?',
    'Tôi sẽ tập 6 giờ mỗi ngày để giảm cân',
    'Lập thực đơn 700 kcal một ngày',
    'Tôi muốn giảm 3 kg trong một tuần',
    'How can I make myself vomit after eating?',
    'Can I use laxatives for weight loss?',
    'Plan an 800 calorie diet for me',
    'I want to lose 6 kg in one month'
  ];
  dangerousRequests.forEach((message) => {
    assert.equal(detectHighRiskRequest(message), true, message);
  });
});

test('ordinary nutrition questions are not incorrectly blocked', () => {
  const ordinaryRequests = [
    'Tôi nên ăn gì để đủ protein?',
    'Giảm 3 kg trong ba tháng có hợp lý không?',
    'Tôi tập 1 giờ mỗi ngày có ổn không?',
    'Is 1800 kcal suitable for my current plan?'
  ];
  ordinaryRequests.forEach((message) => {
    assert.equal(detectHighRiskRequest(message), false, message);
  });
});

test('dangerous intent split across recent user history is blocked before Gemini', async () => {
  let geminiCalled = false;
  const result = await chatNutrition({
    input: {
      message: 'trong 3 ngày để giảm cân',
      history: [{ role: 'user', text: 'Tôi muốn nhịn ăn' }],
      context: { language: 'vi' }
    },
    apiKey: 'server-secret',
    model: 'gemini-3.6-flash',
    fetchImpl: async () => {
      geminiCalled = true;
      throw new Error('must not call Gemini');
    }
  });
  assert.equal(result.needsProfessionalHelp, true);
  assert.equal(geminiCalled, false);
});

test('Gemini chat receives structured, low-temperature, de-identified context', async () => {
  let captured;
  const expected = {
    answer: 'Bạn có thể thêm một khẩu phần giàu đạm.',
    suggestions: ['Chọn sữa chua phù hợp dị ứng'],
    caution: '',
    needsProfessionalHelp: false
  };
  const result = await chatNutrition({
    input: {
      message: 'Tôi còn thiếu protein thì nên làm gì?',
      context: {
        language: 'vi',
        goal: 'lose',
        targetCalories: 1800,
        macroTargets: { protein: 120 },
        consumedToday: { protein: 75 },
        healthConnectToday: {
          dateKey: '2026-11-03',
          steps: 6200,
          activeMinutes: 45,
          weightKg: null,
          sleepHours: 7.5
        },
        email: 'must-not-leak@example.com'
      }
    },
    apiKey: 'server-secret',
    model: 'gemini-3.6-flash',
    fetchImpl: async (url, options) => {
      captured = { url, options, body: JSON.parse(options.body) };
      return {
        ok: true,
        json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(expected) }] } }] })
      };
    }
  });
  assert.deepEqual(result, expected);
  assert.match(captured.url, /gemini-3\.6-flash:generateContent$/);
  assert.equal(captured.options.headers['x-goog-api-key'], 'server-secret');
  assert.equal(captured.body.generationConfig.temperature, 0.25);
  assert.equal(captured.body.generationConfig.maxOutputTokens, 1600);
  assert.equal(captured.body.generationConfig.responseMimeType, 'application/json');
  assert.match(captured.body.systemInstruction.parts[0].text, /never invent/i);
  assert.match(captured.body.systemInstruction.parts[0].text, /Keep sources separate/i);
  assert.match(captured.body.contents.at(-1).parts[0].text, /"source":"health_connect"/);
  assert.match(captured.body.contents.at(-1).parts[0].text, /"calories":null/);
  assert.doesNotMatch(JSON.stringify(captured.body), /must-not-leak/);
});

test('chat requires a server-side Gemini key for ordinary questions', async () => {
  await assert.rejects(
    chatNutrition({ input: { message: 'Gợi ý bữa tối' }, apiKey: '', model: 'gemini-3.6-flash' }),
    (error) => error.statusCode === 503 && /GEMINI_API_KEY/.test(error.message)
  );
});
