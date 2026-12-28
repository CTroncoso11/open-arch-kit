import { AllowNull, BelongsTo, Column, DataType, ForeignKey, HasMany, HasOne, Model, PrimaryKey, Table, Unique } from 'sequelize-typescript';

@Table
export class Team extends Model {
  @PrimaryKey
  @Column
  id!: number;

  @AllowNull(false)
  @Unique
  @Column(DataType.STRING)
  name!: string;

  @HasMany(() => Player)
  players!: Player[];

  @HasOne(() => Stadium)
  stadium?: Stadium;
}

@Table({ tableName: 'players' })
export class Player extends Model {
  @PrimaryKey
  @Column
  id!: number;

  @ForeignKey(() => Team)
  @AllowNull(false)
  @Column
  teamId!: number;

  @BelongsTo(() => Team)
  team!: Team;
}

@Table
export class Stadium extends Model {
  @PrimaryKey
  @Column
  id!: number;

  @ForeignKey(() => Team)
  @Column
  teamId?: number;

  @BelongsTo(() => Team)
  team?: Team;
}
