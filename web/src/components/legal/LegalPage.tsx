import { useEffect } from 'react';
import { communityTexts } from '../../../../src/i18n/community.ts';
import { legalHash, PACKAGES_HASH, HOME_HASH } from '../cloud/route';
import { TEXT_LINK, TEXT_LINK_HERE } from '../community/look';
import { COMPLAINTS_ADDRESS } from './contact';

interface LegalPageProps {
  page: 'terms' | 'privacy';
  /** The address for complaints; the real one comes from COMPLAINTS_ADDRESS. */
  contact?: string;
}

/** The terms and the privacy page: true to what the server and the panel keep, marked as a draft for legal review. */
export function LegalPage({ page, contact = COMPLAINTS_ADDRESS }: LegalPageProps) {
  const t = communityTexts();
  const doc = page === 'terms' ? t.legal.terms : t.legal.privacy;

  useEffect(() => {
    document.title = `${doc.title} · Oak`;
  }, [doc.title]);

  const pages = [
    { hash: HOME_HASH, name: t.nav.home, isHere: false },
    { hash: PACKAGES_HASH, name: t.nav.community, isHere: false },
    { hash: legalHash('terms'), name: t.nav.terms, isHere: page === 'terms' },
    { hash: legalHash('privacy'), name: t.nav.privacy, isHere: page === 'privacy' },
  ];

  return (
    <main key={page} aria-label={doc.title} className="min-h-0 overflow-auto bg-soft">
      <div className="mx-auto flex max-w-[720px] flex-col gap-4 px-4 py-6 sm:px-8 sm:py-10">
        <nav aria-label={t.nav.legal} className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
          {pages.map(({ hash, name, isHere }) => (
            <a key={hash} href={hash} aria-current={isHere ? 'page' : undefined} className={isHere ? TEXT_LINK_HERE : TEXT_LINK}>
              {name}
            </a>
          ))}
        </nav>
        <div role="note" className="rounded-md border border-[#e6d694] bg-prop-soft px-3 py-2 text-xs text-[#5e4a00]">
          {t.legal.draft}
        </div>
        <article className="flex flex-col gap-6 rounded-md border border-line bg-white px-5 py-6 text-sm leading-relaxed text-ink wrap-anywhere sm:px-8 sm:py-8">
          <header className="flex flex-col gap-2">
            <h1 className="text-xl font-bold text-navy">{doc.title}</h1>
            <p>{doc.intro}</p>
          </header>
          {doc.sections.map((section) => (
            <section key={section.heading} className="flex flex-col gap-2">
              <h2 className="text-[15px] font-bold text-navy">{section.heading}</h2>
              {section.paragraphs?.map((text) => (
                <p key={text}>{text}</p>
              ))}
              {section.bullets && (
                <ul className="flex list-disc flex-col gap-1.5 pl-5 marker:text-steel">
                  {section.bullets.map((text) => (
                    <li key={text}>{text}</li>
                  ))}
                </ul>
              )}
            </section>
          ))}
          {contact.trim() !== '' && (
            <p role="note" className="border-t border-line pt-4 font-bold">
              {t.legal.complaints(contact.trim())}
            </p>
          )}
        </article>
      </div>
    </main>
  );
}
