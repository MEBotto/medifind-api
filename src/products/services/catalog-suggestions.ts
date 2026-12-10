import AppDataSource from '@/data-source';
import { normalizeCatalogSearchField } from './inventory-search';
import { rankSuggestions, SuggestionCandidate, SuggestionQuery } from './catalog-suggestion-score';

export async function catalogSuggestions(query: SuggestionQuery) {
  const table = query.type === 'PRODUCT' ? 'catalog_products' : query.type === 'CATEGORY' ? 'categories' : 'laboratories';
  const name = normalizeCatalogSearchField('p.name');
  const term = normalizeCatalogSearchField('$1::text');
  const similarity = 'similarity(' + name + ', ' + term + ')';
  return AppDataSource.transaction(async manager => {
    await manager.query("SELECT set_config('pg_trgm.similarity_threshold', '0.25', true)");
    const product = query.type === 'PRODUCT';
    const fields = product ? ', p.active, p.barcode, p.dose, p.unit, p.presentation, p."laboratoryId", l.name AS "laboratoryName"' : '';
    const join = product ? ' LEFT JOIN laboratories l ON l.id = p."laboratoryId"' : '';
    const exact = product && query.barcode ? ' OR p.barcode = $2' : '';
    const priority = exact ? '(p.barcode IS NOT DISTINCT FROM $2) DESC, ' : '';
    const rows: SuggestionCandidate[] = await manager.query(
      'SELECT p.id, p.name, ' + similarity + ' AS "nameSimilarity"' + fields +
      ' FROM ' + table + ' p' + join +
      ' WHERE p.name IS NOT NULL AND (' + name + ' % ' + term + exact + ')' +
      ' ORDER BY ' + priority + '"nameSimilarity" DESC, p.id ASC LIMIT 80',
      exact ? [query.name, query.barcode] : [query.name],
    );
    return rankSuggestions(query, rows);
  });
}
