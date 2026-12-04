import { Index, Entity, PrimaryGeneratedColumn, Column, OneToMany } from 'typeorm';
import { Product } from './Product';

@Entity('laboratories')
@Index('IDX_inventory_search_lab_name', { synchronize: false })
export class Laboratory {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ nullable: true })
  name: string;

  @OneToMany(() => Product, product => product.laboratory)
  products: Product[];
}