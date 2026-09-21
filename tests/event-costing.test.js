import assert from 'node:assert/strict';
import {
  calculateEventItemSnapshot,
  convertCostingQuantity,
  pricingDisplay,
  resolveInventoryPricing
} from '../event-costing.js';

const sugar = {
  id: 'sugar',
  name: 'Açúcar',
  category: 'Insumos',
  unit: 'g',
  purchasePrice: 83,
  purchaseQty: 6290,
  purchaseUnit: 'g'
};

const sugarPricing = resolveInventoryPricing(sugar);
assert.equal(sugarPricing.unitPrice, 83 / 6290);
assert.ok(Math.abs(pricingDisplay(sugarPricing).value - 13.195548489666136) < 1e-10);
assert.equal(pricingDisplay(sugarPricing).unit, 'kg');

assert.equal(convertCostingQuantity(1, 'kg', 'g'), 1000);
assert.equal(convertCostingQuantity(750, 'g', 'kg'), 0.75);
assert.equal(convertCostingQuantity(1.5, 'L', 'ml'), 1500);

const usedSugar = calculateEventItemSnapshot({
  inventoryItem: sugar,
  qtyRaw: 2,
  qtyUnit: 'kg',
  returnedRaw: 500,
  returnedUnit: 'g'
});
assert.equal(usedSugar.quantity, 2000);
assert.equal(usedSugar.returned, 500);
assert.equal(usedSugar.consumed, 1500);
assert.ok(Math.abs(usedSugar.totalCost - (1500 * 83 / 6290)) < 1e-10);

assert.throws(() => calculateEventItemSnapshot({
  inventoryItem: sugar,
  qtyRaw: 1,
  qtyUnit: 'kg',
  returnedRaw: 1100,
  returnedUnit: 'g'
}), error => error.code === 'RETURN_EXCEEDS_TAKEN');

assert.throws(
  () => resolveInventoryPricing({ id: 'missing-price', name: 'Sem preço', unit: 'g' }),
  error => error.code === 'MISSING_PRICE'
);
assert.throws(
  () => resolveInventoryPricing({ id: 'missing-factor', name: 'Sem fator', unit: 'g', purchasePrice: 20 }),
  error => error.code === 'MISSING_FACTOR'
);

const forgedClientRow = {
  inventoryItem: sugar,
  qtyRaw: 1,
  qtyUnit: 'kg',
  returnedRaw: 0,
  returnedUnit: 'kg',
  purchasePrice: 0.01,
  purchaseQty: 999999
};
const protectedResult = calculateEventItemSnapshot(forgedClientRow);
assert.equal(protectedResult.unitPrice, 83 / 6290);

const closedSnapshot = { ...usedSugar, pricingSource: 'event-snapshot' };
const repricedSugar = { ...sugar, purchasePrice: 166 };
const preserved = calculateEventItemSnapshot({
  inventoryItem: repricedSugar,
  qtyRaw: 2,
  qtyUnit: 'kg',
  returnedRaw: 500,
  returnedUnit: 'g',
  pricingSnapshot: closedSnapshot
});
assert.equal(preserved.unitPrice, closedSnapshot.unitPrice);
assert.equal(preserved.totalCost, closedSnapshot.totalCost);

console.log('event-costing tests passed');
