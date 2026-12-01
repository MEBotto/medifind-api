import { Entity, PrimaryColumn, Column, ManyToOne, JoinColumn, Check, UpdateDateColumn, Index } from 'typeorm';
import { User } from '@/users/models/User';
import { PharmacyProduct } from '@/products/models/PharmacyProduct';

@Entity('cart_items')
@Check('CHK_cart_items_quantity', '"quantity" BETWEEN 1 AND 999')
@Index('IDX_cart_items_listing', ['listingId'])
export class CartItem {
  @PrimaryColumn('uuid')
  userId: string;

  @PrimaryColumn('uuid')
  listingId: string;

  @ManyToOne(() => User, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId', foreignKeyConstraintName: 'FK_cart_items_user' })
  user: User;

  @ManyToOne(() => PharmacyProduct, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'listingId', foreignKeyConstraintName: 'FK_cart_items_listing' })
  listing: PharmacyProduct;

  @Column('int')
  quantity: number;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
