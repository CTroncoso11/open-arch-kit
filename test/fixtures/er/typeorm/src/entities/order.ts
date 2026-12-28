import { Column, Entity, JoinTable, ManyToMany, ManyToOne } from 'typeorm';
import { Base } from './base';
import type { User } from './user';

@Entity()
export class Order extends Base {
  @Column('numeric')
  total!: number;

  @ManyToOne(() => User, (u) => u.orders, { nullable: false })
  customer!: User;

  @ManyToOne('User')
  reviewer?: User;

  @ManyToMany(() => Product)
  @JoinTable()
  products!: Product[];
}

@Entity()
export class Product extends Base {
  @Column()
  name!: string;

  @ManyToMany(() => Order, (o) => o.products)
  orders!: Order[];
}
