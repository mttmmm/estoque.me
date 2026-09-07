import { convertUnits } from "./unit-converter";

export interface CatalogItem {
  purchasePrice: number;
  purchaseQty: number;
  purchaseUnit: string;
  unitPrice: number;
  baseUnit: string;
}

export const SPREADSHEET_CATALOG: Record<string, CatalogItem> = {
  "café de kg": { purchasePrice: 75.0, purchaseQty: 1.0, purchaseUnit: "kg", unitPrice: 75.0, baseUnit: "kg" },
  "pacote 250 gramas": { purchasePrice: 17.5, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 17.5, baseUnit: "un" },
  "leite integral": { purchasePrice: 8.0, purchaseQty: 1.0, purchaseUnit: "L", unitPrice: 8.0, baseUnit: "L" },
  "leite vegetal": { purchasePrice: 12.5, purchaseQty: 1.0, purchaseUnit: "L", unitPrice: 12.5, baseUnit: "L" },
  "galão de água": { purchasePrice: 11.0, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 11.0, baseUnit: "un" },
  "agua tonica": { purchasePrice: 7.0, purchaseQty: 1.0, purchaseUnit: "L", unitPrice: 7.0, baseUnit: "L" },
  "açucar": { purchasePrice: 83.0, purchaseQty: 6290.0, purchaseUnit: "g", unitPrice: 0.013196, baseUnit: "g" },
  "adoçante": { purchasePrice: 38.9, purchaseQty: 562.5, purchaseUnit: "g", unitPrice: 0.069156, baseUnit: "g" },
  "mexedor": { purchasePrice: 565.0, purchaseQty: 15818.0, purchaseUnit: "g", unitPrice: 0.035719, baseUnit: "g" },
  "canudo": { purchasePrice: 51.34, purchaseQty: 523.5, purchaseUnit: "g", unitPrice: 0.098071, baseUnit: "g" },
  "guardanapo": { purchasePrice: 41.95, purchaseQty: 220.0, purchaseUnit: "g", unitPrice: 0.190682, baseUnit: "g" },
  "perfex (folhas)": { purchasePrice: 0.18, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 0.18, baseUnit: "un" },
  "xarope caramelo": { purchasePrice: 60.9, purchaseQty: 1000.0, purchaseUnit: "ml", unitPrice: 0.0609, baseUnit: "ml" },
  "xaropes avelã": { purchasePrice: 60.9, purchaseQty: 1000.0, purchaseUnit: "ml", unitPrice: 0.0609, baseUnit: "ml" },
  "xaropes doce de leite": { purchasePrice: 60.9, purchaseQty: 1000.0, purchaseUnit: "ml", unitPrice: 0.0609, baseUnit: "ml" },
  "xarope citrico": { purchasePrice: 60.9, purchaseQty: 1000.0, purchaseUnit: "ml", unitPrice: 0.0609, baseUnit: "ml" },
  "chocolate quente": { purchasePrice: 718.0, purchaseQty: 40.0, purchaseUnit: "un", unitPrice: 17.95, baseUnit: "un" },
  "calda - chocolate": { purchasePrice: 15.0, purchaseQty: 1000.0, purchaseUnit: "g", unitPrice: 0.015, baseUnit: "g" },
  "cha quente": { purchasePrice: 0.6, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 0.6, baseUnit: "un" },
  "nutella": { purchasePrice: 175.0, purchaseQty: 3000.0, purchaseUnit: "g", unitPrice: 0.058333, baseUnit: "g" },
  "pistache": { purchasePrice: 140.0, purchaseQty: 3000.0, purchaseUnit: "g", unitPrice: 0.046667, baseUnit: "g" },
  "capsula de gás": { purchasePrice: 3.5, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 3.5, baseUnit: "un" },
  "chantilly": { purchasePrice: 19.9, purchaseQty: 1.0, purchaseUnit: "L", unitPrice: 19.9, baseUnit: "L" },
  "adesivos": { purchasePrice: 65.0, purchaseQty: 288.0, purchaseUnit: "un", unitPrice: 0.225694, baseUnit: "un" },
  "pelota da bike": { purchasePrice: 25.0, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 25.0, baseUnit: "un" },
  "cardapio": { purchasePrice: 3.5, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 3.5, baseUnit: "un" },
  "stencil": { purchasePrice: 15.0, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 15.0, baseUnit: "un" },
  "chocolate para polvilhar": { purchasePrice: 35.0, purchaseQty: 1000.0, purchaseUnit: "g", unitPrice: 0.035, baseUnit: "g" },
  "saco de lixo": { purchasePrice: 0.5, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 0.5, baseUnit: "un" },
  "petit full": { purchasePrice: 31.5, purchaseQty: 1000.0, purchaseUnit: "g", unitPrice: 0.0315, baseUnit: "g" },
  "vasilha pet full": { purchasePrice: 0.0, purchaseQty: 0.0, purchaseUnit: "un", unitPrice: 0, baseUnit: "un" },
  "copos 100 ml": { purchasePrice: 0.23, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 0.23, baseUnit: "un" },
  "copos papel 180 ml": { purchasePrice: 0.3, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 0.3, baseUnit: "un" },
  "copos acrilico 200 ml": { purchasePrice: 0.35, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 0.35, baseUnit: "un" },
  "taça de acrilico": { purchasePrice: 0.35, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 0.35, baseUnit: "un" },
  "saco de gelo": { purchasePrice: 10.0, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 10.0, baseUnit: "un" },
  "cha - iced tea": { purchasePrice: 0, purchaseQty: 1, purchaseUnit: "kg", unitPrice: 0.0, baseUnit: "kg" },
  "plotagem da bike": { purchasePrice: 95.0, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 95.0, baseUnit: "un" },
  "seibem": { purchasePrice: 3.5, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 3.5, baseUnit: "un" },
  "petit four": { purchasePrice: 78.0, purchaseQty: 1000.0, purchaseUnit: "kg", unitPrice: 0.078, baseUnit: "kg" },
  "brownie": { purchasePrice: 3.3, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 3.3, baseUnit: "un" },
  "água mineral copo": { purchasePrice: 1.0, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 1.0, baseUnit: "un" },
  "refresqueira (água saborizada)": { purchasePrice: 40.0, purchaseQty: 5.0, purchaseUnit: "un", unitPrice: 8.0, baseUnit: "un" },
  "face coffee (impressão naespuma)": { purchasePrice: 800.0, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 800.0, baseUnit: "un" },
  "chopp tradicional (30l)": { purchasePrice: 700.0, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 700.0, baseUnit: "un" },
  "chopp tradicional (50l)": { purchasePrice: 800.0, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 800.0, baseUnit: "un" },
  "chopp heineken (30l)": { purchasePrice: 800.0, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 800.0, baseUnit: "un" },
  "chopp heineken (50l)": { purchasePrice: 900.0, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 900.0, baseUnit: "un" },
  "chopp brahma (30l)": { purchasePrice: 800.0, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 800.0, baseUnit: "un" },
  "chopp brahma (50l)": { purchasePrice: 900.0, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 900.0, baseUnit: "un" },
  "locação super automática(bsb/rec)": { purchasePrice: 250.0, purchaseQty: 1.0, purchaseUnit: "un", unitPrice: 250.0, baseUnit: "un" }
};

export function lookupSpreadsheetData(name: string | undefined): CatalogItem | null {
  if (!name) return null;
  const clean = name.toLowerCase().trim();
  for (const [key, val] of Object.entries(SPREADSHEET_CATALOG)) {
    if (clean.includes(key) || key.includes(clean)) return val;
  }
  return null;
}

export interface CalculationInput {
  purchasePrice: number;
  purchaseQty: number;
  purchaseUnit: string;
  qtyLevada: number;
  qtyLevadaUnit: string;
  qtyVoltou: number;
  qtyVoltouUnit: string;
}

export interface CalculationResult {
  unitPrice: number | null;
  consumedQty: number;
  totalCost: number;
}

export function calculateItemCost(input: CalculationInput): CalculationResult {
  const { purchasePrice, purchaseQty, purchaseUnit, qtyLevada, qtyLevadaUnit, qtyVoltou, qtyVoltouUnit } = input;

  let unitPrice = null;
  if (purchasePrice > 0 && purchaseQty > 0) {
    unitPrice = purchasePrice / purchaseQty;
  }

  const levadaInPack = convertUnits(qtyLevada, qtyLevadaUnit, purchaseUnit);
  const voltouInPack = convertUnits(qtyVoltou, qtyVoltouUnit, purchaseUnit);
  const consumedInPack = Math.max(0, levadaInPack - voltouInPack);

  const totalCost = unitPrice !== null ? consumedInPack * unitPrice : 0;

  return {
    unitPrice,
    consumedQty: consumedInPack,
    totalCost,
  };
}
