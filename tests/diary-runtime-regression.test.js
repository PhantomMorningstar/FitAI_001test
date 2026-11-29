const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(
  path.join(__dirname, '..', 'public', 'assets', 'js', 'app.js'),
  'utf8'
);

function functionSource(name, nextName) {
  const start = source.indexOf(`function ${name}(`);
  const endMarker = nextName.startsWith('document.')
    ? nextName
    : `function ${nextName}(`;
  const end = source.indexOf(endMarker, start);
  assert.notEqual(start, -1, `${name} must exist`);
  assert.notEqual(end, -1, `${nextName} must exist after ${name}`);
  return source.slice(start, end);
}

test('diary item renderer references its item argument and not unrelated profile data', () => {
  const renderer = functionSource('createFoodDiaryItemElement', 'loadDiaryFromFirebase');
  assert.doesNotMatch(renderer, /\bdata\.healthContext/);
  assert.match(renderer, /item\.foodName/);
  assert.match(renderer, /FitAIFoodEntryUtils\.scaleFoodEntry\(\s*item/);
});

test('health-context hydration remains inside the profile renderer', () => {
  const renderer = functionSource('updateProfileUI', 'document.addEventListener("DOMContentLoaded"');
  assert.match(renderer, /data\.healthContext\?\.pregnant/);
  assert.match(renderer, /data\.healthContext\?\.clinicianSupervised/);
});

test('camera keeps food confirmation available without nutrition data but prevents unsupported saving', () => {
  const noNutritionBranch = source.slice(
    source.indexOf('if (!payload.candidates?.length)'),
    source.indexOf('recognizedFoodCandidates = payload.candidates')
  );
  const confirmationHandler = source.slice(
    source.indexOf("confirmFoodCandidateBtn.addEventListener('click'"),
    source.indexOf('function resetVisionForServingChange')
  );
  const nutritionPreview = source.slice(
    source.indexOf('function refreshSelectedNutritionPreview()'),
    source.indexOf('function updateSuggestedFoodQuantity()')
  );

  assert.match(noNutritionBranch, /payload\.recognizedFoods\?\.length/);
  assert.match(noNutritionBranch, /confirmFoodCandidateBtn\) confirmFoodCandidateBtn\.hidden = false/);
  assert.match(noNutritionBranch, /Open Food Facts đang tạm thời không khả dụng/);
  assert.doesNotMatch(noNutritionBranch, /Gemini hiện tạm thời không khả dụng/);
  assert.match(confirmationHandler, /typeof candidate\.calories !== 'number' \|\| !candidate\.source/);
  assert.match(confirmationHandler, /candidateNameConfirmed = true/);
  assert.match(confirmationHandler, /confirmFoodCandidateBtn\.textContent = translateUI\('Đã xác nhận tên món'\)/);
  assert.match(confirmationHandler, /confirmFoodCandidateBtn\.disabled = true/);
  assert.match(confirmationHandler, /Không tìm thấy dữ liệu có nguồn/);
  assert.match(confirmationHandler, /manualFoodNutrition\.hidden = false/);
  assert.match(confirmationHandler, /refreshSelectedNutritionPreview\(\)/);
  assert.match(nutritionPreview, /scaleNutritionByQuantity\(/);
  assert.match(nutritionPreview, /showFoodAnalysis\(/);
  assert.match(source, /source: manualNutritionSource/);
  assert.match(source, /previewManualFoodNutrition\?\.addEventListener\('click'/);
  assert.match(source, /showFoodAnalysis\(\{[\s\S]*?source: manualNutritionSource/);
  assert.match(source, /candidate\[nutrient\] == null/);
  assert.match(source, /manualFoodNutritionFields\.forEach/);
  assert.match(source, /manuallyEnteredNutrients/);
  assert.match(source, /manualFoodSearchOnline\.href/);
});
