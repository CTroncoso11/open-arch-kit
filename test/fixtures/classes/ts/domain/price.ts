export enum Currency {
  CLP = 'CLP',
  PEN = 'PEN',
}

export interface PriceRule {
  readonly name: string;
  apply(amount: number): number;
}

export abstract class Price {
  protected amount: number;
  private currency: Currency;
  static count = 0;

  constructor(amount: number, currency: Currency, private readonly product: Product) {
    this.amount = amount;
    this.currency = currency;
  }

  abstract calculate(): number;

  isValidOn(date: Date): boolean {
    return date.getTime() > 0;
  }
}

export class ListPrice extends Price implements PriceRule {
  readonly name = 'lista';
  #origin = 'erp';

  calculate(): number {
    return this.amount;
  }

  apply(amount: number): number {
    return amount;
  }

  static of(base: Price, rule: PriceRule): ListPrice {
    return base as ListPrice;
  }
}

export class Product {
  sku = '';
  tags: string[] = [];
}
