const UNIT_DEFINITIONS = {
  g: { family: 'mass', factor: 1, label: 'g' },
  kg: { family: 'mass', factor: 1000, label: 'kg' },
  ml: { family: 'volume', factor: 1, label: 'ml' },
  l: { family: 'volume', factor: 1000, label: 'L' },
  un: { family: 'unit', factor: 1, label: 'un' },
  cx: { family: 'box', factor: 1, label: 'cx' },
  pct: { family: 'package', factor: 1, label: 'pct' },
  fd: { family: 'bundle', factor: 1, label: 'fd' },
  m: { family: 'length', factor: 1, label: 'm' }
};

const UNIT_ALIASES = {
  grama: 'g', gramas: 'g',
  quilo: 'kg', quilos: 'kg', quilograma: 'kg', quilogramas: 'kg',
  mililitro: 'ml', mililitros: 'ml',
  litro: 'l', litros: 'l',
  unidade: 'un', unidades: 'un'
};

export class CostingError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'CostingError';
    this.code = code;
  }
}

export function normalizeCostingUnit(unit) {
  const normalized = String(unit || '').trim().toLowerCase();
  return UNIT_ALIASES[normalized] || normalized;
}

export function costingUnitLabel(unit) {
  const normalized = normalizeCostingUnit(unit);
  return UNIT_DEFINITIONS[normalized]?.label || String(unit || '');
}

export function areCostingUnitsCompatible(fromUnit, toUnit) {
  const from = UNIT_DEFINITIONS[normalizeCostingUnit(fromUnit)];
  const to = UNIT_DEFINITIONS[normalizeCostingUnit(toUnit)];
  return Boolean(from && to && from.family === to.family);
}

export function convertCostingQuantity(value, fromUnit, toUnit) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric < 0) {
    throw new CostingError('INVALID_QUANTITY', 'Informe uma quantidade válida e não negativa.');
  }
  const from = UNIT_DEFINITIONS[normalizeCostingUnit(fromUnit)];
  const to = UNIT_DEFINITIONS[normalizeCostingUnit(toUnit)];
  if (!from || !to || from.family !== to.family) {
    throw new CostingError(
      'INCOMPATIBLE_UNITS',
      `Não é possível converter ${costingUnitLabel(fromUnit) || 'a unidade informada'} para ${costingUnitLabel(toUnit) || 'a unidade do estoque'}.`
    );
  }
  return (numeric * from.factor) / to.factor;
}

function positiveNumber(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : null;
}

export function resolveInventoryPricing(item) {
  if (!item) throw new CostingError('ITEM_NOT_FOUND', 'Produto não encontrado no estoque.');

  const explicitPurchasePrice = positiveNumber(item.purchasePrice);
  const explicitFactor = positiveNumber(item.purchaseQty);
  const inventoryUnit = costingUnitLabel(item.unit || item.purchaseUnit || 'un');

  if (explicitPurchasePrice != null) {
    if (explicitFactor == null) {
      throw new CostingError('MISSING_FACTOR', `O produto "${item.name || 'selecionado'}" não possui fator de correção cadastrado no estoque.`);
    }
    const purchaseUnit = costingUnitLabel(item.purchaseUnit || item.unit || 'un');
    return {
      purchasePrice: explicitPurchasePrice,
      purchaseQty: explicitFactor,
      purchaseUnit,
      unitPrice: explicitPurchasePrice / explicitFactor,
      source: 'inventory-purchase'
    };
  }

  const inventoryUnitPrice = positiveNumber(item.unitPrice ?? item.lastPrice);
  if (inventoryUnitPrice == null) {
    throw new CostingError('MISSING_PRICE', `O produto "${item.name || 'selecionado'}" não possui preço cadastrado no estoque.`);
  }

  return {
    purchasePrice: inventoryUnitPrice,
    purchaseQty: 1,
    purchaseUnit: inventoryUnit,
    unitPrice: inventoryUnitPrice,
    source: 'inventory-unit'
  };
}

export function pricingDisplay(pricing) {
  const unit = normalizeCostingUnit(pricing?.purchaseUnit);
  const unitPrice = Number(pricing?.unitPrice);
  if (!Number.isFinite(unitPrice)) return null;
  if (unit === 'g') return { value: unitPrice * 1000, unit: 'kg' };
  if (unit === 'ml') return { value: unitPrice * 1000, unit: 'L' };
  return { value: unitPrice, unit: costingUnitLabel(pricing.purchaseUnit) };
}

export function calculateEventItemSnapshot({
  inventoryItem,
  qtyRaw,
  qtyUnit,
  returnedRaw = 0,
  returnedUnit,
  pricingSnapshot = null,
  capturedAt = new Date().toISOString()
}) {
  if (!inventoryItem) throw new CostingError('ITEM_NOT_FOUND', 'Produto não encontrado no estoque.');
  const took = Number(qtyRaw);
  const returned = returnedRaw === '' || returnedRaw == null ? 0 : Number(returnedRaw);
  if (!Number.isFinite(took) || took <= 0) {
    throw new CostingError('INVALID_QUANTITY', `Informe a quantidade levada de "${inventoryItem.name || 'produto'}".`);
  }
  if (!Number.isFinite(returned) || returned < 0) {
    throw new CostingError('INVALID_RETURNED', `A quantidade que voltou de "${inventoryItem.name || 'produto'}" não pode ser negativa.`);
  }

  const pricing = pricingSnapshot?.unitPrice != null
    ? {
        purchasePrice: Number(pricingSnapshot.purchasePrice) || null,
        purchaseQty: Number(pricingSnapshot.purchaseQty) || null,
        purchaseUnit: costingUnitLabel(pricingSnapshot.purchaseUnit || inventoryItem.unit),
        unitPrice: Number(pricingSnapshot.unitPrice),
        source: pricingSnapshot.pricingSource || 'event-snapshot'
      }
    : resolveInventoryPricing(inventoryItem);

  const baseUnit = costingUnitLabel(inventoryItem.unit || pricing.purchaseUnit);
  const tookInPricingUnit = convertCostingQuantity(took, qtyUnit, pricing.purchaseUnit);
  const returnedInPricingUnit = convertCostingQuantity(returned, returnedUnit || qtyUnit, pricing.purchaseUnit);
  if (returnedInPricingUnit > tookInPricingUnit + Number.EPSILON) {
    throw new CostingError('RETURN_EXCEEDS_TAKEN', `A quantidade que voltou de "${inventoryItem.name || 'produto'}" não pode ser maior que a quantidade levada.`);
  }

  const quantity = convertCostingQuantity(took, qtyUnit, baseUnit);
  const returnedBase = convertCostingQuantity(returned, returnedUnit || qtyUnit, baseUnit);
  const consumed = Math.max(0, quantity - returnedBase);
  const consumedInPricingUnit = Math.max(0, tookInPricingUnit - returnedInPricingUnit);
  const totalCost = consumedInPricingUnit * pricing.unitPrice;

  return {
    itemId: inventoryItem.id,
    itemName: inventoryItem.name || '',
    category: inventoryItem.category || '',
    purchasePrice: pricing.purchasePrice,
    purchaseQty: pricing.purchaseQty,
    purchaseUnit: pricing.purchaseUnit,
    unitPrice: pricing.unitPrice,
    pricingSource: pricing.source,
    pricingCapturedAt: pricingSnapshot?.pricingCapturedAt || capturedAt,
    quantity,
    qtyRaw: took,
    qtyUnit: costingUnitLabel(qtyUnit),
    returned: returnedBase,
    returnedRaw: returned,
    returnedUnit: costingUnitLabel(returnedUnit || qtyUnit),
    consumed,
    totalCost
  };
}
