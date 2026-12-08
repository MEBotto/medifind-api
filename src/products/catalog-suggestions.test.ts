import { rankSuggestions, scoreSuggestion, SuggestionQuerySchema } from './services/catalog-suggestion-score';

describe('catalog suggestions', () => {
  const query = SuggestionQuerySchema.parse({ type: 'PRODUCT', name: 'Ibuprofeno', dose: '400', unit: 'mg', barcode: '123456', presentation: '20 comprimidos' });
  const matching = { id: 'a', name: 'Ibuprofeno', nameSimilarity: 1, dose: 400, unit: 'miligramos', barcode: '123456', presentation: '20 comprimidos' };
  it('normalizes aliases and prioritizes exact barcode', () => {
    expect(scoreSuggestion(query, matching)).toMatchObject({ score: 100, barcodeMatch: true, conflicts: [] });
    expect(rankSuggestions(query, [{ ...matching, id: 'b', barcode: '222222' }, matching])[0].id).toBe('a');
  });
  it('flags conflicting strength even with exact barcode', () => {
    expect(scoreSuggestion(query, { ...matching, dose: 600 }).conflicts).toContain('dose');
    expect(scoreSuggestion(query, { ...matching, unit: 'g' }).conflicts).toContain('unit');
  });
  it('distinguishes missing attributes from matches', () => {
    expect(scoreSuggestion(query, { ...matching, dose: null }).unknown).toContain('dose');
  });
  it('rejects malformed or unbounded queries', () => {
    expect(SuggestionQuerySchema.safeParse({ type: 'PRODUCT', name: 'x' }).success).toBe(false);
    expect(SuggestionQuerySchema.safeParse({ type: 'PRODUCT', name: 'Test', dose: '-1' }).success).toBe(false);
    expect(SuggestionQuerySchema.safeParse({ type: 'CATEGORY', name: 'Test', limit: 1000 }).success).toBe(false);
  });
  it('bounds results and flags different presentations', () => {
    expect(scoreSuggestion(query, { ...matching, presentation: '10 comprimidos' }).conflicts).toContain('presentation');
    expect(rankSuggestions(query, Array.from({ length: 20 }, (_, i) => ({ ...matching, id: String(i) })))).toHaveLength(8);
  });
});
