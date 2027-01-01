const PAGE = /\?page=([^&]*)$/;

function decoded(text: string): string | undefined {
  try {
    return decodeURIComponent(text) || undefined;
  } catch {
    return undefined;
  }
}

/** The page that an address names at its end. */
export const pageIn = (address: string): string | undefined => decoded(PAGE.exec(address)?.[1] ?? '');

const withoutPage = (address: string): string => address.replace(PAGE, '');

/** The same address, for `page`. */
export const atPage = (address: string, page: string | undefined): string => `${withoutPage(address)}${page === undefined ? '' : `?page=${encodeURIComponent(page)}`}`;

/** The file of the address; undefined also for an address written by hand that cannot be read. */
export const linkedFile = (): string | undefined => decoded(withoutPage(location.hash).slice(1));
