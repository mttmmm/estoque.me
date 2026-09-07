/**
 * Unit converter for the Estoque Itinerante system.
 * Handles seamless conversions between common inventory units.
 */

export type Unit = 'g' | 'kg' | 'L' | 'ml' | 'un' | 'cx' | 'pct' | 'fd' | 'm';

export function convertUnits(val: number, fromUnit: string | undefined, toUnit: string | undefined): number {
  if (!fromUnit || !toUnit || fromUnit === toUnit) return val || 0;

  const f = fromUnit.toLowerCase().trim();
  const t = toUnit.toLowerCase().trim();

  // Weight / Mass
  if (f === 'g' && t === 'kg') return (val || 0) / 1000;
  if (f === 'kg' && t === 'g') return (val || 0) * 1000;

  // Volume
  if ((f === 'ml' || f === 'mililitros') && (t === 'l' || t === 'litros')) return (val || 0) / 1000;
  if ((f === 'l' || f === 'litros') && (t === 'ml' || t === 'mililitros')) return (val || 0) * 1000;

  return val || 0;
}
