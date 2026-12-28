import dark from '../../assets/oak/logo-oscuro.svg';
import light from '../../assets/oak/logo.svg';

/** The logo has its colours inside the file, so each theme shows its own. */
export function OakLogo({ className = 'h-12' }: { className?: string }) {
  return (
    <>
      <img src={light} alt="Oak" className={`${className} w-auto self-start dark:hidden`} />
      <img src={dark} alt="Oak" className={`${className} hidden w-auto self-start dark:block`} />
    </>
  );
}
