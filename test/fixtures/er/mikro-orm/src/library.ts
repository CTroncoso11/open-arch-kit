import { Collection, Entity, Enum, ManyToMany, ManyToOne, OneToMany, OneToOne, PrimaryKey, Property, type Ref } from '@mikro-orm/core';

export enum BookStatus {
  Draft = 'draft',
  Published = 'published',
}

@Entity({ tableName: 'authors' })
export class Author {
  @PrimaryKey()
  id!: number;

  @Property({ unique: true })
  email!: string;

  @Property()
  name?: string;

  @OneToMany(() => Book, (b) => b.author)
  books = new Collection<Book>(this);

  @OneToOne(() => Bio, (b) => b.author)
  bio?: Bio;
}

@Entity()
export class Bio {
  @PrimaryKey()
  id!: number;

  @OneToOne(() => Author)
  author!: Author;
}

@Entity()
export class Book {
  @PrimaryKey({ type: 'uuid' })
  uuid!: string;

  @Property()
  title!: string;

  @Enum(() => BookStatus)
  status: BookStatus = BookStatus.Draft;

  @ManyToOne()
  author!: Ref<Author>;

  @ManyToOne(() => Publisher, { nullable: true })
  publisher?: Publisher;

  @ManyToMany(() => Tag)
  tags = new Collection<Tag>(this);
}

@Entity()
export class Publisher {
  @PrimaryKey()
  id!: number;

  @Property()
  name!: string;
}

@Entity()
export class Tag {
  @PrimaryKey()
  id!: number;

  @ManyToMany(() => Book, (b) => b.tags)
  books = new Collection<Book>(this);
}
