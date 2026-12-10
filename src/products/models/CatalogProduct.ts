import {
  Entity,
  Check,
  Index,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  OneToMany,
  Unique,
} from 'typeorm';
import { Laboratory } from './Laboratory';
import { Category } from './Category';
import { PharmacyProduct } from './PharmacyProduct';

@Entity('catalog_products')
@Check('CHK_catalog_product_status_reason', '("active" OR ("deactivationReason" IS NOT NULL AND length(trim("deactivationReason")) >= 3))')
@Index('IDX_inventory_search_product_name', { synchronize: false })
@Index('IDX_inventory_search_product_barcode', { synchronize: false })
@Index('IDX_inventory_search_product_presentation', { synchronize: false })
@Unique('UQ_catalog_products_barcode', ['barcode'])
export class CatalogProduct {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'boolean', default: true })
  active: boolean;

  @Column({ type: 'varchar', length: 500, nullable: true })
  deactivationReason: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  statusChangedAt: Date | null;

  @Column({ type: 'varchar', length: 255 })
  name: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  barcode: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  presentation: string | null;

  @Column({ type: 'int', nullable: true })
  dose: number | null;

  @Column({ type: 'varchar', length: 20, nullable: true })
  unit: string | null;

  @ManyToOne(() => Laboratory, {
    nullable: true,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({
    name: 'laboratoryId',
    foreignKeyConstraintName: 'FK_catalog_products_laboratory',
  })
  laboratory: Laboratory | null;

  @ManyToOne(() => Category, {
    nullable: true,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({
    name: 'categoryId',
    foreignKeyConstraintName: 'FK_catalog_products_category',
  })
  category: Category | null;

  @OneToMany(() => PharmacyProduct, (listing) => listing.product)
  listings: PharmacyProduct[];
}
