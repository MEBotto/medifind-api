import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn, OneToMany, Index } from 'typeorm';
import { Shift } from '../../shifts/models/Shift';
import { Product } from '../../products/models/Product';
import { User } from '../../users/models/User';

import { MediaAsset } from '@/media/models/MediaAsset';

@Entity('pharmacies')
@Index('UQ_pharmacies_logo', ['logoId'], { unique: true })
@Index('UQ_pharmacies_cover', ['coverId'], { unique: true })
export class Pharmacy {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { nullable: true })
  logoId: string | null;
  @ManyToOne(() => MediaAsset, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'logoId', foreignKeyConstraintName: 'FK_pharmacies_logo' })
  logo: MediaAsset | null;
  @Column('uuid', { nullable: true })
  coverId: string | null;
  @ManyToOne(() => MediaAsset, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'coverId', foreignKeyConstraintName: 'FK_pharmacies_cover' })
  cover: MediaAsset | null;

  @Column({ nullable: true })
  name: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;
  @Column({ type: 'varchar', length: 254, nullable: true })
  commercialEmail: string | null;
  @Column({ type: 'varchar', length: 15, nullable: true })
  whatsapp: string | null;
  @Column({ type: 'varchar', length: 500, nullable: true })
  website: string | null;

  @Column({ nullable: true })
  adress: string;

  @Column('numeric', { precision: 9, scale: 6, nullable: true })
  lat: number;

  @Column('numeric', { precision: 9, scale: 6, nullable: true })
  lng: number;

  @Column({ type: 'bigint', nullable: true })
  phone: string;

  @Column({ type: 'jsonb', default: [] })
  weeklyHours: { dayOfWeek: number; opensAt: string; closesAt: string }[];

  @Column({ type: 'jsonb', default: [] })
  specialHours: { date: string; open24Hours: boolean; intervals: { opensAt: string; closesAt: string }[] }[];

  @Column({ type: 'boolean', default: false })
  open24Hours: boolean;

  @Column({ nullable: true })
  openingDays: string;

  @Column({ type: 'time', nullable: true })
  openingTime: string;

  @Column({ type: 'time', nullable: true })
  closingTime: string;

  @ManyToOne(() => Shift, (shift) => shift.pharmacies, { nullable: true })
  @JoinColumn({ name: 'idShift' })
  shift: Shift | null;

  @OneToMany(() => Product, (product) => product.pharmacy)
  products: Product[];

  @OneToMany(() => User, (user) => user.pharmacy)
  users: User[];
}
