import { Entity, PrimaryColumn, Column, CreateDateColumn, Index, Check } from 'typeorm';
import { ImageCategory } from '../config/image-presets';

export type MediaState = 'staged' | 'ready' | 'deleting';

@Entity('media_assets')
@Index('UQ_media_provider_key', ['provider', 'storageKey'], { unique: true })
@Index('IDX_media_state_created', ['state', 'createdAt'])
@Check('CHK_media_category', "\"category\" IN ('avatar', 'product', 'pharmacy-logo', 'pharmacy-cover')")
@Check('CHK_media_state', "\"state\" IN ('staged', 'ready', 'deleting')")
@Check('CHK_media_dimensions', '"width" > 0 AND "height" > 0 AND "size" > 0')
export class MediaAsset {
  @PrimaryColumn('uuid', { primaryKeyConstraintName: 'PK_media_assets' })
  id: string;

  @Column('varchar', { length: 32 })
  provider: string;

  @Column('varchar', { length: 255 })
  storageKey: string;

  @Column('varchar', { length: 32 })
  category: ImageCategory;

  @Column('varchar', { length: 16 })
  state: MediaState;

  @Column('varchar', { length: 64 })
  mimeType: string;

  @Column('integer')
  size: number;

  @Column('integer')
  width: number;

  @Column('integer')
  height: number;

  @Column('varchar', { length: 64 })
  checksum: string;

  // Historical uploader ID, not an authorization grant.
  @Column('uuid', { nullable: true })
  uploadedBy: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
