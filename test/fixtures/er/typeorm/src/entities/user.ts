import { Column, Entity, JoinColumn, OneToMany, OneToOne } from 'typeorm';
import { Base } from './base';
import { Order } from './order';

@Entity('users')
export class User extends Base {
  @Column({ unique: true })
  email!: string;

  @Column({ type: 'varchar', nullable: true })
  name?: string | null;

  @OneToMany(() => Order, (o) => o.customer)
  orders!: Order[];

  @OneToOne(() => Profile, (p) => p.user)
  profile?: Profile;
}

@Entity()
export class Profile extends Base {
  @Column('text')
  bio!: string;

  @OneToOne(() => User, (u) => u.profile, { nullable: false })
  @JoinColumn({ name: 'user_id' })
  user!: User;
}
