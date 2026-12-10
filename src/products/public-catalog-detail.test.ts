import request from 'supertest';
import express from 'express';
import AppDataSource from '@/data-source';
import router from './routes/public-catalog.routes';

const id = '123e4567-e89b-42d3-a456-426614174000';
const product = { id, name: 'Test product' };
const pharmacy = { id, name: 'Test pharmacy', adress: 'Test address', weeklyHours: [] };
const listing = { id, product, pharmacy, active: true, quantity: 2, price: '12.50' };
const findOne = jest.fn();
const app = express();
app.use('/catalog', router);
app.use((error: { statusCode?: number }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  res.status(error.statusCode ?? 500).end();
});

beforeEach(() => {
  findOne.mockReset();
  jest.spyOn(AppDataSource.manager, 'query').mockResolvedValue([]);
  jest.spyOn(AppDataSource, 'getRepository').mockReturnValue({ findOne } as unknown as ReturnType<typeof AppDataSource.getRepository>);
});
afterEach(() => jest.restoreAllMocks());

describe('Public catalog detail', () => {
  it('returns the global product', async () => {
    findOne.mockResolvedValue(product);
    const response = await request(app).get('/catalog/' + id);
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ ...product, image: null, imageUrl: null, images: [] });
    expect(findOne).toHaveBeenCalledWith(expect.objectContaining({ where: { id, active: true } }));
  });
  it('returns a pharmacy listing without exposing stock', async () => {
    findOne.mockResolvedValue(listing);
    const response = await request(app).get('/catalog/listings/' + id);
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ listingId: id, product, price: '12.50', available: true });
    expect(response.body).not.toHaveProperty('quantity');
    expect(findOne).toHaveBeenCalledWith(expect.objectContaining({ where: { id, active: true, product: { active: true } } }));
  });
  it('returns the gallery and primary image in a listing detail', async () => {
    findOne.mockResolvedValue(listing);
    const assetId = '123e4567-e89b-42d3-a456-426614174001';
    jest.mocked(AppDataSource.manager.query).mockResolvedValueOnce([{ productId: id, assetId, position: 0 }]);
    const response = await request(app).get('/catalog/listings/' + id);
    expect(response.status).toBe(200);
    expect(response.body.product).toMatchObject({
      image: '/api/media/public/' + assetId,
      imageUrl: '/api/media/public/' + assetId,
      images: [{ id: assetId, position: 0, imageUrl: '/api/media/public/' + assetId }],
    });
  });
  it('returns active out-of-stock listings and rejects missing listings', async () => {
    findOne.mockResolvedValueOnce({ ...listing, quantity: 0 }).mockResolvedValueOnce(null);
    const response = await request(app).get('/catalog/listings/' + id);
    expect(response.status).toBe(200);
    expect(response.body.available).toBe(false);
    expect(response.body).not.toHaveProperty('quantity');
    expect((await request(app).get('/catalog/listings/' + id)).status).toBe(404);
  });
  it('returns a listing by product and pharmacy identifiers', async () => {
    findOne.mockResolvedValue(listing);
    const response = await request(app).get('/catalog/' + id + '/pharmacies/' + id);
    expect(response.status).toBe(200);
    expect(response.body.listingId).toBe(id);
    expect(findOne).toHaveBeenCalledWith(expect.objectContaining({
      where: { product: { id, active: true }, pharmacy: { id }, active: true },
    }));
  });
  it('rejects missing products', async () => {
    findOne.mockResolvedValue(null);
    expect((await request(app).get('/catalog/' + id)).status).toBe(404);
  });
  it('validates identifiers before querying', async () => {
    expect((await request(app).get('/catalog/invalid')).status).toBe(400);
    expect((await request(app).get('/catalog/listings/invalid')).status).toBe(400);
    expect(findOne).not.toHaveBeenCalled();
  });
});
