import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  OneToMany,
  Index,
} from 'typeorm';
import { Role } from '../../roles/models/Role';
import { Person } from '../../customers/models/Person';
import { Pharmacy } from '../../pharmacies/models/Pharmacy';
import { FavouritePharmacy } from './FavouritePharmacy';
import { Customer } from '../../customers/models/Customer';

import { MediaAsset } from '../../media/models/MediaAsset';

@Entity('users')
@Index('UQ_users_avatar', ['avatarId'], { unique: true })
export class User {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ unique: true })
  username: string;

  @Column({ unique: true, nullable: true })
  email: string;

  @Column()
  password: string;

  @Column({ type: 'boolean', default: true })
  active: boolean;

  @Column({ type: 'int', default: 0 })
  credentialVersion: number;

  @Column('uuid', { nullable: true })
  avatarId: string | null;

  @ManyToOne(() => MediaAsset, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'avatarId', foreignKeyConstraintName: 'FK_users_avatar' })
  avatar: MediaAsset | null;

  @ManyToOne(() => Role, role => role.users)
  @JoinColumn({ name: 'idRole' })
  role: Role;

  @ManyToOne(() => Person, person => person.users)
  @JoinColumn({ name: 'idPerson' })
  person: Person;

  @ManyToOne(() => Pharmacy, pharmacy => pharmacy.users, { nullable: true })
  @JoinColumn({ name: 'idPharmacy' })
  pharmacy: Pharmacy | null;

  @OneToMany(() => FavouritePharmacy, fp => fp.user)
  favouritePharmacies: FavouritePharmacy[];

  @OneToMany(() => Customer, customer => customer.user)
  customers: Customer[];
}
