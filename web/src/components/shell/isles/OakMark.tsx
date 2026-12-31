import favicon from '../../../assets/oak/favicon.svg';
import faviconDark from '../../../assets/oak/favicon-oscuro.svg';

/** The mark of Oak without its name, in the colours of each theme. */
export const OakMark = () => (
  <>
    <img src={favicon} alt="" className="size-7 dark:hidden" />
    <img src={faviconDark} alt="" className="hidden size-7 dark:block" />
  </>
);
