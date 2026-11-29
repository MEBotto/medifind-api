import { PharmacyProduct } from '../../products/models/PharmacyProduct';
import { Index, Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn } from 'typeorm';
import { Order } from './Order';
import { Product } from '../../products/models/Product';

@Entity('order_items')
@Index('IDX_order_items_listing', ['listing'])
export class OrderItem {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Order, order => order.items)
  @JoinColumn({ name: 'idOrder' })
  order: Order;

  @ManyToOne(() => Product, product => product.orderItems)
  @JoinColumn({ name: 'idProduct' })
  product: Product;

  @ManyToOne(() => PharmacyProduct, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'listingId', foreignKeyConstraintName: 'FK_order_items_listing' })
  listing: PharmacyProduct | null;

  @Column({ type: 'numeric', precision: 12, scale: 2, nullable: true })
  unitPrice: string | null;

  @Column({ type: 'text', nullable: true })
  productName: string | null;

  @Column({ type: 'int', nullable: true })
  amount: number;

  @Column({ type: 'money', nullable: true })
  price: number;
}