import { ListPrice, Price, Product } from '../domain/price.js';

export interface PriceRepository<T extends Price = Price> {
  save(price: T): Promise<void>;
  find(sku: string): Promise<T | undefined>;
}

export class SqlPriceRepository implements PriceRepository<ListPrice> {
  private items: Map<string, ListPrice> = new Map();
  private readonly products: Product[] = [];

  async save(price: ListPrice): Promise<void> {
    this.items.set('x', price);
  }

  async find(sku: string): Promise<ListPrice | undefined> {
    return this.items.get(sku);
  }

  private log(message: string, product?: Product): void {}
}
