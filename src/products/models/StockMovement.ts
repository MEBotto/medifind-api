import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, Index, Check } from 'typeorm';

export const STOCK_MOVEMENT_KINDS = ['OPENING','INITIAL','RESTOCK','RESERVATION','CANCELLATION','ADJUSTMENT','DAMAGED','EXPIRED','OTHER'] as const;
export type StockMovementKind = typeof STOCK_MOVEMENT_KINDS[number];
@Entity('stock_movements')
@Index('IDX_stock_movements_pharmacy_date', ['pharmacyId', 'createdAt', 'id'])
@Index('IDX_stock_movements_listing_date', ['listingId', 'createdAt', 'id'])
@Check('CHK_stock_movement_balance', '"beforeQuantity" >= 0 AND "afterQuantity" >= 0 AND "delta" = "afterQuantity" - "beforeQuantity"')
export class StockMovement {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column('uuid') pharmacyId: string;
  @Column('uuid') listingId: string;
  @Column({type:'text'}) productName: string;
  @Column({type:'varchar',length:20}) kind: StockMovementKind;
  @Column('int') beforeQuantity: number;
  @Column('int') afterQuantity: number;
  @Column('int') delta: number;
  @Column({type:'uuid',nullable:true}) actorId: string | null;
  @Column({type:'varchar',length:16}) actorKind: 'STAFF' | 'CUSTOMER' | 'SYSTEM';
  @Column({type:'uuid',nullable:true}) orderId: string | null;
  @Column({type:'text',nullable:true}) notes: string | null;
  @CreateDateColumn({type:'timestamptz'}) createdAt: Date;
}
