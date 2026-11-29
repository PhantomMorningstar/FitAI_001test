const test = require('node:test');
const assert = require('node:assert/strict');
const {
  scaleNutritionByQuantity,
  suggestQuantity
} = require('../public/assets/js/food-quantity-utils');

test('quantity suggestions require an exact recognized food and object-label match', () => {
  const banana = {
    recognizedFoodName: 'banana',
    recognizedFoodDisplayName: 'chuối'
  };

  assert.equal(suggestQuantity(banana, [{ label: 'banana', count: 3 }]), 3);
  assert.equal(suggestQuantity(
    { recognizedFoodName: 'orange', recognizedFoodDisplayName: 'cam' },
    [{ label: 'orange', count: 2 }]
  ), 2);
  assert.equal(suggestQuantity(
    { recognizedFoodName: 'fried chicken', recognizedFoodDisplayName: 'gà rán' },
    [{ label: 'sandwich', count: 2 }]
  ), 1);
  assert.equal(suggestQuantity(
    { recognizedFoodName: 'energy drink', recognizedFoodDisplayName: 'nước tăng lực' },
    [{ label: 'can', count: 6 }]
  ), 1);
});

test('ambiguous and zero object counts use one serving by default', () => {
  const banana = {
    recognizedFoodName: 'banana',
    recognizedFoodDisplayName: 'chuối'
  };
  assert.equal(suggestQuantity(banana, [
    { label: 'banana', count: 2 },
    { label: 'apple', count: 1 }
  ]), 2);
  assert.equal(suggestQuantity(banana, [{ label: 'banana', count: 0 }]), 1);
  assert.equal(suggestQuantity(banana, [
    { label: 'banana', count: 2 },
    { label: 'banana', count: 3 }
  ]), 1);
  assert.equal(suggestQuantity({
    recognizedFoodName: 'banana',
    recognizedFoodDisplayName: 'apple'
  }, [
    { label: 'banana', count: 2 },
    { label: 'apple', count: 3 }
  ]), 1);
});

test('quantity scaling multiplies sourced nutrients and total serving while preserving missing values', () => {
  const scaled = scaleNutritionByQuantity({
    calories: 115,
    protein: 0,
    carbs: 27.5,
    fat: 0,
    fiber: null,
    servingAmount: 250,
    servingUnit: 'ml',
    source: 'Open Food Facts'
  }, 4);

  assert.deepEqual({
    calories: scaled.calories,
    protein: scaled.protein,
    carbs: scaled.carbs,
    fat: scaled.fat,
    fiber: scaled.fiber,
    servingAmount: scaled.servingAmount,
    servingUnit: scaled.servingUnit,
    quantity: scaled.quantity,
    source: scaled.source
  }, {
    calories: 460,
    protein: 0,
    carbs: 110,
    fat: 0,
    fiber: null,
    servingAmount: 1000,
    servingUnit: 'ml',
    quantity: 4,
    source: 'Open Food Facts'
  });
});

test('quantity scaling rejects invalid counts, invalid nutrients, and totals over 2,000 units', () => {
  const serving = {
    calories: 100,
    protein: 2,
    carbs: 10,
    fat: 1,
    fiber: null,
    servingAmount: 500,
    servingUnit: 'g'
  };

  assert.throws(() => scaleNutritionByQuantity(serving, 0), /1 đến 100/);
  assert.throws(() => scaleNutritionByQuantity(serving, 5), /2\.000/);
  assert.throws(() => scaleNutritionByQuantity({ ...serving, protein: -1 }, 1), /protein/);
});
