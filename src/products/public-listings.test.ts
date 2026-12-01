import request from 'supertest';
import express from 'express';
import router from './routes/public-catalog.routes';
import { PublicCatalogService } from './services/PublicCatalogService';
import { PublicListingsQuerySchema } from './dtos/public-catalog.dto';

const id = '123e4567-e89b-42d3-a456-426614174000';
const app = express();
app.use('/catalog', router);
app.use((error: { statusCode?: number }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  res.status(error.statusCode ?? 500).end();
});
afterEach(() => jest.restoreAllMocks());

describe('public listing search', () => {
  it('allows browsing without a search term and parses multiple filters', () => {
    expect(PublicListingsQuerySchema.parse({ pharmacyId: id + ',' + id, available: 'false' }))
      .toMatchObject({ q: '', pharmacyId: [id, id], available: false, page: 1, limit: 20 });
  });
  it('rejects invalid filters', () => {
    for (const query of [{ pharmacyId: 'bad' }, { available: 'yes' }, { minPrice: '10', maxPrice: '5' },
      { limit: '101' }, { orderBy: 'invalid' }, { minPrice: '-1' }]) {
      expect(PublicListingsQuerySchema.safeParse(query).success).toBe(false);
    }
  });
  it('routes listing search without authentication and validates input', async () => {
    const result = { data: [], pagination: { page: 1, limit: 20, total: 0, pages: 0 } };
    const spy = jest.spyOn(PublicCatalogService.prototype, 'listings').mockResolvedValue(result);
    expect((await request(app).get('/catalog/listings')).body).toEqual(result);
    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ q: '', page: 1 }));
    expect((await request(app).get('/catalog/listings?available=bad')).status).toBe(400);
    expect(spy).toHaveBeenCalledTimes(1);
  });
});
