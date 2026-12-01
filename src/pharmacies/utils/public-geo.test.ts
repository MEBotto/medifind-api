import { distanceKm } from './public-geo';

describe('distanceKm', () => {
  it('returns zero at identical coordinates', () => expect(distanceKm(0, 0, 0, 0)).toBe(0));
  it('returns approximately 111 km per degree at the equator', () => expect(distanceKm(0, 0, 0, 1)).toBeCloseTo(111.19, 1));
  it('handles antipodal points', () => expect(distanceKm(0, 0, 0, 180)).toBeCloseTo(20015.09, 1));
});
