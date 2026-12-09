import { planReviewImages } from './services/ReviewImageSelection';
import { ReviewCatalogRequestSchema } from '../products/dtos/catalog-request.dto';

const a = '00000000-0000-4000-8000-000000000001';
const b = '00000000-0000-4000-8000-000000000002';
const c = '00000000-0000-4000-8000-000000000003';

describe('review image selection', () => {
  it('reorders, adds and removes without modifying input', () => {
    const before = [a,b];
    expect(planReviewImages(before, { originalIds: [a,b], imageIds: [c,b] }))
      .toEqual({ selected: [c,b], added: [c], removed: [a] });
    expect(before).toEqual([a,b]);
  });
  it('rejects stale order or missing original IDs', () => {
    expect(() => planReviewImages([a,b], { originalIds: [b,a], imageIds: [a] })).toThrow('Proposal images changed');
    expect(() => planReviewImages([a,b], { originalIds: [a], imageIds: [a] })).toThrow('Proposal images changed');
  });
  it('rejects duplicate selections and oversized galleries', () => {
    expect(() => planReviewImages([a], { originalIds: [a], imageIds: [a,a] })).toThrow('Invalid image selection');
    expect(() => planReviewImages([], { originalIds: [], imageIds: ['1','2','3','4','5','6'] })).toThrow('Invalid image selection');
  });
  it('allows an explicit empty selection on approval only', () => {
    const imageSelection = { originalIds: [a], imageIds: [] };
    expect(ReviewCatalogRequestSchema.safeParse({ decision: 'APPROVE', imageSelection }).success).toBe(true);
    expect(ReviewCatalogRequestSchema.safeParse({ decision: 'REJECT', reason: 'Invalid', imageSelection }).success).toBe(false);
    expect(ReviewCatalogRequestSchema.safeParse({ decision: 'LINK', entityId: b, imageSelection }).success).toBe(false);
  });
  it('maintains compatibility with approvals without a selection', () => {
    expect(ReviewCatalogRequestSchema.safeParse({ decision: 'APPROVE' }).success).toBe(true);
  });
});
