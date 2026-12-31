import type { Lang } from 'oak-format/engine/i18n/lang.js';

/*
 * What the editor writes in the file of a person, in both languages at once: a file made in one of them is opened in the
 * other, and there it must still be known that nobody chose that name or that text.
 */

export const NEW_PACKET: Readonly<Record<Lang, string>> = { es: 'paquete', en: 'packet' };

export const BODY_SAMPLES: Readonly<Record<Lang, { order: string; orders: string; product: string; shoes: string; hello: string }>> = {
  es: { order: 'pedido', orders: 'pedidos', product: 'producto', shoes: 'Zapatillas', hello: 'Hola' },
  en: { order: 'order', orders: 'orders', product: 'product', shoes: 'Shoes', hello: 'Hello' },
};
