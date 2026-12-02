import { Entity, PrimaryColumn, Column, ManyToOne, JoinColumn, Index, Check } from 'typeorm';
import { MediaAsset } from './MediaAsset';
import { CatalogProduct } from '@/products/models/CatalogProduct';
import { CatalogRequest } from '@/products/models/CatalogRequest';

@Entity('product_images')
@Index('IDX_product_images_product_position', ['productId', 'position'], { unique: true })
@Index('IDX_product_images_request_position', ['requestId', 'position'], { unique: true })
@Check('CHK_product_images_owner', '("productId" IS NULL) <> ("requestId" IS NULL)')
@Check('CHK_product_images_position', '"position" >= 0 AND "position" < 8')
export class ProductImage {
  @PrimaryColumn('uuid', { primaryKeyConstraintName: 'PK_product_images' })
  assetId: string;
  @ManyToOne(() => MediaAsset, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'assetId', foreignKeyConstraintName: 'FK_product_images_asset' })
  asset: MediaAsset;
  @Column('uuid', { nullable: true })
  productId: string | null;
  @ManyToOne(() => CatalogProduct, { nullable: true, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'productId', foreignKeyConstraintName: 'FK_product_images_product' })
  product: CatalogProduct | null;
  @Column('uuid', { nullable: true })
  requestId: string | null;
  @ManyToOne(() => CatalogRequest, { nullable: true, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'requestId', foreignKeyConstraintName: 'FK_product_images_request' })
  request: CatalogRequest | null;
  @Column('integer')
  position: number;
}
