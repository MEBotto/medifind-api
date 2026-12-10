import { z } from 'zod';
import { canonicalCatalogUnit } from './catalog-normalization';

export const SuggestionQuerySchema = z.object({
  type: z.enum(['PRODUCT', 'CATEGORY', 'LABORATORY']),
  name: z.string().trim().min(2).max(255),
  barcode: z.string().trim().min(4).max(100).optional(),
  dose: z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(0).max(2147483647)).optional(),
  unit: z.string().trim().min(1).max(20).optional(),
  presentation: z.string().trim().min(1).max(100).optional(),
  laboratoryId: z.string().uuid().optional(),
}).strict();

export type SuggestionQuery = z.infer<typeof SuggestionQuerySchema>;
export interface SuggestionCandidate {
  id: string;
  name: string;
  nameSimilarity: number;
  active?: boolean;
  barcode?: string | null;
  dose?: number | null;
  unit?: string | null;
  presentation?: string | null;
  laboratoryId?: string | null;
  laboratoryName?: string | null;
}
const normalized = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/\s+/g, ' ');
const unit = (s: string) => canonicalCatalogUnit(s) ?? normalized(s);

export function scoreSuggestion(query: SuggestionQuery, candidate: SuggestionCandidate) {
  const conflicts: string[] = [];
  const unknown: string[] = [];
  const barcodeMatch = query.type === 'PRODUCT' && Boolean(query.barcode && query.barcode === candidate.barcode);
  let total = 40 * Math.max(0, Math.min(1, Number(candidate.nameSimilarity)));
  let weight = 40;
  function compare(label: string, w: number, expected: unknown, actual: unknown) {
    if (expected == null || expected === '') return;
    weight += w;
    if (actual == null || actual === '') unknown.push(label);
    else if (expected === actual) total += w;
    else conflicts.push(label);
  }
  if (query.type === 'PRODUCT') {
    if (candidate.active === false) conflicts.push('disabled');
    compare('laboratory', 25, query.laboratoryId, candidate.laboratoryId);
    // Dose and unit count separately and are never converted implicitly.
    compare('dose', 10, query.dose, candidate.dose);
    compare('unit', 10, query.unit && unit(query.unit), candidate.unit && unit(candidate.unit));
    compare('presentation', 15, query.presentation && normalized(query.presentation), candidate.presentation && normalized(candidate.presentation));
    if (query.barcode && candidate.barcode && !barcodeMatch) conflicts.push('barcode');
  }
  return { ...candidate, score: Math.round(100 * total / weight), barcodeMatch, conflicts, unknown };
}

export function rankSuggestions(query: SuggestionQuery, candidates: SuggestionCandidate[]) {
  return candidates.map(candidate => scoreSuggestion(query, candidate))
    .sort((a,b) => Number(b.barcodeMatch) - Number(a.barcodeMatch) ||
      Number(a.conflicts.length > 0) - Number(b.conflicts.length > 0) ||
      b.score - a.score || a.id.localeCompare(b.id)).slice(0, 8);
}
