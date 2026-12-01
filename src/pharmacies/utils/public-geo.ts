import { z } from 'zod';

const coordinate = z.string().trim().min(1).transform(Number).pipe(z.number().finite());
export const geoFields = {
  lat: coordinate.pipe(z.number().min(-90).max(90)).optional(),
  lng: coordinate.pipe(z.number().min(-180).max(180)).optional(),
  radiusKm: coordinate.pipe(z.number().positive().max(500)).optional(),
};

export function validateGeo(data: { lat?: number; lng?: number; radiusKm?: number; orderBy?: string }, ctx: z.RefinementCtx) {
  if ((data.lat === undefined) !== (data.lng === undefined)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['lng'], message: 'lat and lng must be provided together' });
  }
  if (data.lat === undefined && (data.radiusKm !== undefined || data.orderBy === 'distance')) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['lat'], message: 'Radius and distance ordering require coordinates' });
  }
}

export const pharmacyDistanceSql = `(6371 * acos(LEAST(1, GREATEST(-1,
  cos(radians(:lat)) * cos(radians(pharmacy.lat)) *
  cos(radians(pharmacy.lng) - radians(:lng)) +
  sin(radians(:lat)) * sin(radians(pharmacy.lat))
))))`;

export function distanceKm(lat: number, lng: number, targetLat: number, targetLng: number) {
  const rad = Math.PI / 180;
  const a = Math.sin((targetLat - lat) * rad / 2) ** 2 +
    Math.cos(lat * rad) * Math.cos(targetLat * rad) * Math.sin((targetLng - lng) * rad / 2) ** 2;
  return Number((12742 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, a))))).toFixed(2));
}
