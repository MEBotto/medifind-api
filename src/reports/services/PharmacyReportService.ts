import AppDataSource from '@/data-source';
import { AppError } from '@/middleware/error.middleware';
import { Pharmacy } from '@/pharmacies/models/Pharmacy';
import { comparisonPeriod, type PharmacyReportQuery } from '../dtos/pharmacy-report.dto';

type Summary = {
  total: number; pending: number; preparing: number; ready: number; delivered: number; cancelled: number;
  estimatedKnownSubtotal: string | null; ordersWithUnknownPrice: number; ordersWithoutEstimate: number;
};
type Series = { date: string; total: number; pending: number; preparing: number; ready: number; delivered: number; cancelled: number };
type Product = { listingId: string | null; name: string; units: number; orders: number };
type Inventory = { active: number; inactive: number; available: number; low: number; out: number; units: number };
type Stock = { kind: string; count: number; incoming: number; outgoing: number };
type Preparation = { averageMinutes: number | null; samples: number };
const counts = `COUNT(*)::int AS total,
 COUNT(*) FILTER (WHERE state = 'pending')::int AS pending,
 COUNT(*) FILTER (WHERE state = 'preparing')::int AS preparing,
 COUNT(*) FILTER (WHERE state = 'ready')::int AS ready,
 COUNT(*) FILTER (WHERE state = 'delivered')::int AS delivered,
 COUNT(*) FILTER (WHERE state = 'cancelled')::int AS cancelled`;
const range = `"pharmacyId" = $1 AND date >= $2::date AND date < $3::date + INTERVAL '1 day'`;

export async function getPharmacyReport(pharmacyId: string, query: PharmacyReportQuery) {
  return AppDataSource.transaction('REPEATABLE READ', async manager => {
    if (!await manager.getRepository(Pharmacy).existsBy({ id: pharmacyId })) throw new AppError(404, 'Pharmacy not found');
    const previous = comparisonPeriod(query);
    const params = [pharmacyId, query.dateFrom, query.dateTo];
    // Order.date is a legacy timestamp without zone. Match the existing order filters.
    const summary = async (from: string, to: string): Promise<Summary> => {
      const rows = await manager.query(`SELECT ${counts},
        SUM(COALESCE("estimatedKnownSubtotal", "checkoutTotal")) FILTER (WHERE state <> 'cancelled')::text AS "estimatedKnownSubtotal",
        COUNT(*) FILTER (WHERE state <> 'cancelled' AND "hasUnknownPrice" IS TRUE)::int AS "ordersWithUnknownPrice",
        COUNT(*) FILTER (WHERE state <> 'cancelled' AND COALESCE("estimatedKnownSubtotal", "checkoutTotal") IS NULL)::int AS "ordersWithoutEstimate"
        FROM orders WHERE ${range}`, [pharmacyId, from, to]) as Summary[];
      return rows[0];
    };
    const current = await summary(query.dateFrom, query.dateTo);
    const prior = await summary(previous.dateFrom, previous.dateTo);
    // date_trunc is parameterized; zero-fill missing periods on the server.
    const series = await manager.query(`
      WITH buckets AS (
        SELECT DISTINCT date_trunc($4::text, d)::date AS bucket
        FROM generate_series($2::date::timestamp, $3::date::timestamp, INTERVAL '1 day') d
      ), groups AS (
        SELECT date_trunc($4::text, date)::date AS bucket, ${counts}
        FROM orders WHERE ${range} GROUP BY 1
      )
      SELECT to_char(b.bucket, 'YYYY-MM-DD') AS date,
        COALESCE(g.total,0) AS total, COALESCE(g.pending,0) AS pending,
        COALESCE(g.preparing,0) AS preparing, COALESCE(g.ready,0) AS ready,
        COALESCE(g.delivered,0) AS delivered, COALESCE(g.cancelled,0) AS cancelled
      FROM buckets b LEFT JOIN groups g USING (bucket) ORDER BY b.bucket
    `, [...params, query.groupBy]) as Series[];
    const products = await manager.query(`
      SELECT i."listingId" AS "listingId",
        COALESCE(MAX(NULLIF(i."productName", '')), 'Producto sin nombre') AS name,
        SUM(i.amount)::int AS units, COUNT(DISTINCT o.id)::int AS orders
      FROM order_items i JOIN orders o ON o.id = i."idOrder"
      WHERE o."pharmacyId" = $1 AND o.date >= $2::date AND o.date < $3::date + INTERVAL '1 day'
        AND o.state <> 'cancelled' AND i.amount > 0
      GROUP BY i."listingId", CASE WHEN i."listingId" IS NULL THEN COALESCE(i."productName", '') END
      ORDER BY units DESC, name ASC, i."listingId" ASC LIMIT 10
    `, params) as Product[];
    const [inventory] = await manager.query(`
      SELECT COUNT(*) FILTER (WHERE active)::int AS active,
        COUNT(*) FILTER (WHERE NOT active)::int AS inactive,
        COUNT(*) FILTER (WHERE active AND quantity > "lowStockThreshold")::int AS available,
        COUNT(*) FILTER (WHERE active AND quantity > 0 AND quantity <= "lowStockThreshold")::int AS low,
        COUNT(*) FILTER (WHERE active AND quantity = 0)::int AS out,
        COALESCE(SUM(quantity) FILTER (WHERE active),0)::int AS units
      FROM pharmacy_products WHERE "pharmacyId" = $1
    `, [pharmacyId]) as Inventory[];
    const movements = await manager.query(`
      SELECT kind, COUNT(*)::int AS count,
        COALESCE(SUM(delta) FILTER (WHERE delta > 0),0)::int AS incoming,
        COALESCE(SUM(-delta) FILTER (WHERE delta < 0),0)::int AS outgoing
      FROM stock_movements WHERE "pharmacyId" = $1
        AND "createdAt" >= ($2::date::timestamp AT TIME ZONE 'America/Argentina/Buenos_Aires')
        AND "createdAt" < (($3::date + 1)::timestamp AT TIME ZONE 'America/Argentina/Buenos_Aires')
      GROUP BY kind ORDER BY kind
    `, params) as Stock[];
    const [preparation] = await manager.query(`
      WITH transitions AS (
        SELECT a."entityId", MIN(a."createdAt") FILTER (WHERE a."newValues"->>'state' = 'preparing') AS preparing,
          MIN(a."createdAt") FILTER (WHERE a."newValues"->>'state' = 'ready') AS ready
        FROM audit_logs a JOIN orders o ON o.id = a."entityId"
        WHERE a."pharmacyId" = $1 AND o."pharmacyId" = $1 AND a."entityType" = 'Order'
          AND a.action = 'PHARMACY_ORDER_TRANSITION' AND o.date >= $2::date
          AND o.date < $3::date + INTERVAL '1 day'
        GROUP BY a."entityId"
      )
      SELECT COUNT(*)::int AS samples,
        ROUND(AVG(EXTRACT(EPOCH FROM (ready - preparing)) / 60),1)::float8 AS "averageMinutes"
      FROM transitions WHERE ready >= preparing
    `, params) as Preparation[];
    return { period: query, previousPeriod: previous, generatedAt: new Date().toISOString(), current, previous: prior,
      series, products, inventory, movements, preparation };
  });
}
