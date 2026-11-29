import { Pharmacy } from '../../pharmacies/models/Pharmacy';
import { Index, Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, ManyToOne, JoinColumn, OneToMany } from 'typeorm';
import { Customer } from '../../customers/models/Customer';
import { User } from '../../users/models/User';
import { OrderItem } from './OrderItem';

export enum OrderState {
  PENDING = 'pending',
  PREPARING = 'preparing',
  CANCELLED = 'cancelled',
  READY = 'ready',
  DELIVERED = 'delivered'
}

@Entity('orders')
@Index('IDX_orders_pharmacy', ['pharmacy'])
export class Order {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('int', { generated: 'increment' })
  number: number;

  @CreateDateColumn({ type: 'timestamp' })
  date: Date;

  @ManyToOne(() => Customer, customer => customer.orders)
  @JoinColumn({ name: 'idCustomer' })
  customer: Customer;

  @ManyToOne(() => Pharmacy, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'pharmacyId', foreignKeyConstraintName: 'FK_orders_pharmacy' })
  pharmacy: Pharmacy | null;

  @Column({ type: 'numeric', precision: 18, scale: 2, nullable: true })
  checkoutTotal: string | null;

  @Column({ type: 'numeric', precision: 18, scale: 2, nullable: true })
  estimatedKnownSubtotal: string | null;

  @Column({ type: 'boolean', nullable: true })
  hasUnknownPrice: boolean | null;

  @Column({ type: 'money', nullable: true })
  totalPrice: number;

  @Column({ type: 'timestamp', nullable: true })
  voidedAt: Date;

  @Column({ type: 'text', nullable: true })
  voidReason: string;

  @ManyToOne(() => User)
  @JoinColumn({ name: 'voidedBy' })
  voidedByUser: User;

  @Column({
    type: 'enum',
    enum: OrderState,
    default: OrderState.PENDING
  })
  state: OrderState;

  @OneToMany(() => OrderItem, item => item.order)
  items: OrderItem[];
}