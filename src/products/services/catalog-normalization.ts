/** Preserve commercial spelling; normalize whitespace and Unicode, not title case. */
export const cleanCatalogText = (value: string): string => value.normalize('NFC').trim().replace(/\s+/gu, ' ');
export const catalogIdentity = (value: string): string => cleanCatalogText(value).toLowerCase();
const aliases: Record<string, string[]> = {
  mg: ['mg', 'miligramo', 'miligramos'],
  g: ['g', 'gramo', 'gramos'],
  'µg': ['µg', 'μg', 'ug', 'mcg', 'microgramo', 'microgramos'],
  ml: ['ml', 'mililitro', 'mililitros'],
  l: ['l', 'litro', 'litros'],
  UI: ['ui', 'iu', 'unidad internacional', 'unidades internacionales'],
  un: ['un', 'u', 'unidad', 'unidades'],
  '%': ['%', 'porcentaje'],
  'mg/ml': ['mg/ml'], 'mg/g': ['mg/g'], 'µg/ml': ['µg/ml', 'μg/ml', 'mcg/ml'],
  'UI/ml': ['ui/ml', 'iu/ml'], 'g/l': ['g/l'], mmol: ['mmol'], mEq: ['meq'],
};
export function canonicalCatalogUnit(value: string): string | undefined {
  const normalized = catalogIdentity(value);
  return Object.keys(aliases).find(unit => aliases[unit].includes(normalized));
}
export const catalogIdentitySQL = (field: string) => "lower(trim(regexp_replace(COALESCE(" + field + ", ''), '[[:space:]]+', ' ', 'g')))";
export const catalogUnitSQL = (field: string) => 'CASE ' + catalogIdentitySQL(field) +
  Object.entries(aliases).flatMap(([unit, values]) => values.map(value => " WHEN '" + value + "' THEN '" + unit.toLowerCase() + "'")).join('') +
  ' ELSE ' + catalogIdentitySQL(field) + ' END';
export function normalizeCatalogPayload(payload: Record<string, unknown>): Record<string, unknown> {
  const cleaned = { ...payload };
  for (const field of ['name', 'presentation'] as const) if (typeof cleaned[field] === 'string') cleaned[field] = cleanCatalogText(cleaned[field]);
  if (typeof cleaned.unit === 'string') {
    const unit = canonicalCatalogUnit(cleaned.unit);
    if (unit) cleaned.unit = unit;
    else if (!cleaned.unit.trim()) delete cleaned.unit;
  }
  return cleaned;
}
