import { productImages, presentProduct, pharmacyImages } from '@/media/services/MediaPresentation';
import { distanceKm, pharmacyDistanceSql } from '@/pharmacies/utils/public-geo';
import AppDataSource from '@/data-source';
import { AppError } from '@/middleware/error.middleware';
import { CatalogProduct } from '../models/CatalogProduct';
import { PharmacyProduct } from '../models/PharmacyProduct';
import { PublicCatalogQuery, ProductPharmaciesQuery, PublicListingsQuery, PublicCatalogFiltersQuery } from '../dtos/public-catalog.dto';

export class PublicCatalogService {

  private createListingsQuery() {
    return AppDataSource.getRepository(PharmacyProduct).createQueryBuilder('listing')
      .innerJoinAndSelect('listing.product', 'product')
      .innerJoinAndSelect('listing.pharmacy', 'pharmacy')
      .leftJoinAndSelect('product.category', 'category')
      .leftJoinAndSelect('product.laboratory', 'laboratory')
      .where('listing.active = true AND product.active = true');
  }

  async filters(filters: PublicCatalogFiltersQuery = {}) {
    const qb = this.createListingsQuery();
    if (filters.pharmacyId?.length) qb.andWhere('pharmacy.id IN (:...pharmacyIds)', { pharmacyIds: filters.pharmacyId });
    if (filters.lat !== undefined && filters.lng !== undefined) {
      qb.andWhere('pharmacy.lat IS NOT NULL AND pharmacy.lng IS NOT NULL');
      if (filters.radiusKm !== undefined) {
        qb.andWhere(`${pharmacyDistanceSql} <= :radiusKm`, {
          lat: filters.lat, lng: filters.lng, radiusKm: filters.radiusKm,
        });
      }
    }
    const getOptions = async (alias: 'category' | 'laboratory' | 'pharmacy') => {
      const rows = await qb.clone()
        .select(`${alias}.id`, 'id')
        .addSelect(`${alias}.name`, 'name')
        .addSelect('COUNT(DISTINCT listing.id)', 'count')
        .andWhere(`${alias}.id IS NOT NULL`)
        .groupBy(`${alias}.id`)
        .addGroupBy(`${alias}.name`)
        .orderBy(`${alias}.name`, 'ASC')
        .addOrderBy(`${alias}.id`, 'ASC')
        .getRawMany<{ id: string; name: string; count: string }>();
      return rows.map(row => ({ id: row.id, name: row.name, count: Number(row.count) }));
    };
    const [categories, laboratories, pharmacies] = await Promise.all([
      getOptions('category'), getOptions('laboratory'), getOptions('pharmacy'),
    ]);
    return { categories, laboratories, pharmacies };
  }

  async listings(filters: PublicListingsQuery) {
    const qb = this.createListingsQuery();
    if (filters.q) {
      qb.andWhere('(product.name ILIKE :term OR product.barcode ILIKE :term OR laboratory.name ILIKE :term)', {
        term: `%${filters.q.replace(/[\\%_]/g, '\\$&')}%`,
      });
    }
    if (filters.pharmacyId) qb.andWhere('pharmacy.id IN (:...pharmacyIds)', { pharmacyIds: filters.pharmacyId });
    if (filters.categoryId) qb.andWhere('category.id IN (:...categoryIds)', { categoryIds: filters.categoryId });
    if (filters.laboratoryId) qb.andWhere('laboratory.id IN (:...laboratoryIds)', { laboratoryIds: filters.laboratoryId });
    if (filters.minPrice !== undefined) qb.andWhere('listing.price >= :minPrice', { minPrice: filters.minPrice });
    if (filters.maxPrice !== undefined) qb.andWhere('listing.price <= :maxPrice', { maxPrice: filters.maxPrice });
    if (filters.available !== undefined) qb.andWhere(filters.available ? 'listing.quantity > 0' : 'listing.quantity = 0');
    const sort = { name: 'product.name', price: 'listing.price', updatedAt: 'listing.updatedAt' } as const;
    if (filters.lat !== undefined && filters.lng !== undefined) {
      qb.andWhere('pharmacy.lat IS NOT NULL AND pharmacy.lng IS NOT NULL')
        .setParameters({ lat: filters.lat, lng: filters.lng });
      if (filters.radiusKm !== undefined) qb.andWhere(`${pharmacyDistanceSql} <= :radiusKm`, { radiusKm: filters.radiusKm });
      if (filters.orderBy === 'distance') qb.addSelect(pharmacyDistanceSql, 'distance_km').orderBy('distance_km', filters.order);
    }
    if (filters.orderBy !== 'distance') qb.orderBy(sort[filters.orderBy], filters.order, 'NULLS LAST');
    qb.addOrderBy('listing.id', 'ASC');
    const [listings, total] = await qb.skip((filters.page - 1) * filters.limit).take(filters.limit).getManyAndCount();
    const galleries = await productImages(listings.map(listing => listing.product.id));
    return {
      data: listings.map(listing => ({
        product: presentProduct(listing.product, galleries),
        availability: {
          listingId: listing.id,
          pharmacy: {
            ...pharmacyImages(listing.pharmacy), id: listing.pharmacy.id, name: listing.pharmacy.name, address: listing.pharmacy.adress,
            lat: listing.pharmacy.lat, lng: listing.pharmacy.lng, phone: listing.pharmacy.phone,
          },
          price: listing.price, available: listing.quantity > 0, updatedAt: listing.updatedAt, distanceKm: filters.lat !== undefined && filters.lng !== undefined && listing.pharmacy.lat != null && listing.pharmacy.lng != null
            ? distanceKm(filters.lat, filters.lng, Number(listing.pharmacy.lat), Number(listing.pharmacy.lng)) : null,
        },
      })),
      pagination: { page: filters.page, limit: filters.limit, total, pages: Math.ceil(total / filters.limit) },
    };
  }

  async search({ q, page, limit }: PublicCatalogQuery) {
    const query = AppDataSource.getRepository(CatalogProduct)
      .createQueryBuilder('product')
      .innerJoin('product.listings', 'listing', 'listing.active = true AND listing.quantity > 0')
      .leftJoinAndSelect('product.laboratory', 'laboratory')
      .leftJoinAndSelect('product.category', 'category')
      .where('product.active = true').andWhere('(product.name ILIKE :term OR product.barcode ILIKE :term OR laboratory.name ILIKE :term)', {
        term: `%${q.replace(/[\\%_]/g, '\\$&')}%`,
      })
      .distinct(true)
      .orderBy('product.name', 'ASC')
      .addOrderBy('product.id', 'ASC')
      .skip((page - 1) * limit).take(limit);
    const [products, total] = await query.getManyAndCount();
    const galleries = await productImages(products.map(product => product.id));
    return { data: products.map(product => presentProduct(product, galleries)), pagination: { page, limit, total, pages: Math.ceil(total / limit) } };
  }

  async detail(productId: string) {
    const product = await AppDataSource.getRepository(CatalogProduct).findOne({
      where: { id: productId, active: true }, relations: { laboratory: true, category: true },
    });
    if (!product) throw new AppError(404, 'Catalog product not found');
    return presentProduct(product, await productImages([product.id]));
  }

  async pharmacyListingDetail(productId: string, pharmacyId: string) {
    const listing = await AppDataSource.getRepository(PharmacyProduct).findOne({
      where: { product: { id: productId, active: true }, pharmacy: { id: pharmacyId }, active: true },
    });
    if (!listing) throw new AppError(404, 'Listing not found');
    return this.listingDetail(listing.id);
  }

  async listingDetail(id: string) {
    const listing = await AppDataSource.getRepository(PharmacyProduct).findOne({
      where: { id, active: true, product: { active: true } }, relations: { product: { laboratory: true, category: true }, pharmacy: true },
    });
    if (!listing) throw new AppError(404, 'Listing not found');
    const { pharmacy } = listing;
    const galleries = await productImages([listing.product.id]);
    return {
      listingId: listing.id, product: presentProduct(listing.product, galleries), price: listing.price,
      available: listing.quantity > 0, updatedAt: listing.updatedAt,
      pharmacy: { ...pharmacyImages(pharmacy), id: pharmacy.id, name: pharmacy.name, address: pharmacy.adress,
        lat: pharmacy.lat, lng: pharmacy.lng, phone: pharmacy.phone, weeklyHours: pharmacy.weeklyHours },
    };
  }

  async pharmacies(productId: string, filters: ProductPharmaciesQuery) {
    const product = await AppDataSource.getRepository(CatalogProduct).findOne({
      where: { id: productId, active: true }, relations: { laboratory: true, category: true },
    });
    if (!product) throw new AppError(404, 'Catalog product not found');

    const qb = AppDataSource.getRepository(PharmacyProduct)
      .createQueryBuilder('listing')
      .innerJoinAndSelect('listing.pharmacy', 'pharmacy')
      .where('listing.productId = :productId', { productId })
      .andWhere('listing.active = true')
      .innerJoin('listing.product', 'activeProduct', 'activeProduct.active = true')
      .andWhere('listing.quantity > 0');

    // Match the existing pharmacy search: spherical distance in km, clamped for numerical safety.
    if (filters.lat !== undefined && filters.lng !== undefined) {
      const distance = `(6371 * acos(LEAST(1, GREATEST(-1,
        cos(radians(:lat)) * cos(radians(pharmacy.lat)) *
        cos(radians(pharmacy.lng) - radians(:lng)) +
        sin(radians(:lat)) * sin(radians(pharmacy.lat))
      ))))`;
      qb.andWhere('pharmacy.lat IS NOT NULL AND pharmacy.lng IS NOT NULL')
        .setParameters({ lat: filters.lat, lng: filters.lng })
        .addSelect(distance, 'distance_km');
      if (filters.radiusKm !== undefined) {
        qb.andWhere(`${distance} <= :radiusKm`, { radiusKm: filters.radiusKm });
      }
      if (filters.orderBy === 'distance') qb.orderBy('distance_km', filters.order);
    }
    if (filters.orderBy === 'price') qb.orderBy('listing.price', filters.order, 'NULLS LAST');
    if (filters.orderBy === 'name') qb.orderBy('pharmacy.name', filters.order, 'NULLS LAST');
    qb.addOrderBy('listing.id', 'ASC');

    // getRawAndEntities preserves the calculated distance alongside hydrated entities.
    const total = await qb.getCount();
    const { entities, raw } = await qb.skip((filters.page - 1) * filters.limit)
      .take(filters.limit).getRawAndEntities();
    const pharmacies = entities.map((listing, index) => ({
      listingId: listing.id,
      pharmacy: {
        ...pharmacyImages(listing.pharmacy), id: listing.pharmacy.id,
        name: listing.pharmacy.name,
        address: listing.pharmacy.adress,
        lat: listing.pharmacy.lat,
        lng: listing.pharmacy.lng,
        phone: listing.pharmacy.phone,
      },
      price: listing.price,
      available: true,
      updatedAt: listing.updatedAt,
      distanceKm: filters.lat === undefined ? null :
        (raw[index]?.distance_km == null ? null : Number(Number(raw[index].distance_km).toFixed(2))),
    }));
    return {
      product: presentProduct(product, await productImages([product.id])), pharmacies,
      pagination: { page: filters.page, limit: filters.limit, total, pages: Math.ceil(total / filters.limit) },
    };
  }
}
