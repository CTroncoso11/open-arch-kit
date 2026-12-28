import { cloud, isConnectionLost, type ConnectorLink, type ConnectorSite, type SendTarget } from '../../../api/cloud';
import { errorText } from '../../../api/errors';
import { copyText } from '../../../export/clipboard';
import { useDoc } from '../../../store/doc';
import { useUi } from '../../../store/ui';
import { panelTexts } from 'oak-format/engine/i18n/panel.js';
import { connectorsTexts } from '../../../../../src/i18n/connectors.ts';
import { ActionMenu, ROW } from '../../ui/ActionMenu';
import { Glyph } from '../../ui/Glyph';
import { openCloudDialog } from '../doc-actions';
import { newNoteUrl, noteText } from './obsidian';
import { NOTE } from './PanelFrame';
import { rememberNotion, rememberPlace, rememberSent, usePlaces, type Places } from './places';
import { SiteMark } from './SiteMark';
import { takesLink, type SiteId } from './sites';
import { copySiteLink, downloadSvg, noOakText, oakOf, sendErrorText, shortName } from './take';

const t = connectorsTexts();
const q = t.quick;
const { notify } = useUi.getState();

/** «Otra web» is not the name of a place: inside a sentence it starts small. */
const nameOf = (site: SiteId): string => (site === 'web' ? t.names.web.toLowerCase() : t.names[site]);
const seePlace = (site: SiteId): void => openCloudDialog('share', site);

interface Trip {
  user: string;
  docId: string;
  title: string;
}

interface QuickRow {
  site: SiteId;
  name: string;
  detail: string;
  run: () => void;
  disabled?: boolean;
  /** It uses the link that anyone can open. */
  isPublic?: boolean;
}

const openPage = (url: string): void => void window.open(url, '_blank', 'noopener,noreferrer');

async function sendToNotion({ user, docId }: Trip, page: SendTarget): Promise<void> {
  if (usePlaces.getState().sending) return;
  usePlaces.setState({ sending: true });
  notify(t.send.sending);
  try {
    await cloud.sendDoc(docId, 'notion', page.id);
    rememberSent(user, docId, page);
    const { url } = page;
    notify(t.send.sent(shortName(page)), 'good', url ? { label: t.send.open, run: () => openPage(url) } : undefined);
  } catch (err) {
    notify(sendErrorText(err), 'bad', { label: q.see, run: () => seePlace('notion') });
    if (isConnectionLost(err)) rememberNotion(user, false);
  } finally {
    usePlaces.setState({ sending: false });
  }
}

async function copyLinkFor({ user, docId, title }: Trip, site: ConnectorSite): Promise<void> {
  let made: ConnectorLink | undefined;
  try {
    await copySiteLink(docId, site, title, (link) => {
      made = link;
    });
    rememberPlace(user, site);
    notify(q.copiedFor(nameOf(site)), 'good');
  } catch (err) {
    notify(made ? q.copyFailed : errorText(err), 'bad', { label: q.see, run: () => seePlace(site) });
  }
}

async function sendToObsidian({ user, title }: Trip): Promise<void> {
  const { file, text } = useDoc.getState();
  const oak = oakOf(file, text);
  if (oak === undefined) return notify(noOakText(file), 'bad');
  const help = { label: q.nothing, run: () => seePlace('obsidian') };
  try {
    await copyText(noteText(oak));
    rememberPlace(user, 'obsidian');
    notify(q.openingObsidian, 'info', help);
    location.href = newNoteUrl(title);
  } catch {
    notify(q.copyFailed, 'bad', { ...help, label: q.see });
  }
}

async function downloadFor({ user, title }: Trip): Promise<void> {
  try {
    await downloadSvg(title);
    rememberPlace(user, 'github');
  } catch (err) {
    notify(panelTexts().export.failed(errorText(err)), 'bad');
  }
}

function notionRow(trip: Trip, { page, sent: { [trip.docId]: sent } }: Places, sending: boolean): QuickRow {
  const row = { site: 'notion', disabled: sending } as const;
  if (sent) {
    const { url } = sent;
    return { ...row, name: url ? t.send.open : t.send.send, detail: q.alreadyIn(shortName(sent)), run: () => (url ? openPage(url) : seePlace('notion')) };
  }
  if (page) return { ...row, name: t.send.send, detail: t.send.target(shortName(page)), run: () => void sendToNotion(trip, page), isPublic: true };
  return { ...row, name: t.send.send, detail: t.send.pickOne, run: () => seePlace('notion') };
}

function rowOf(site: SiteId, trip: Trip, places: Places, sending: boolean): QuickRow {
  if (site === 'notion' && places.notion) return notionRow(trip, places, sending);
  if (takesLink(site)) return { site, name: site === 'web' ? t.copyHtml : t.copyLink, detail: q.forSite(nameOf(site)), run: () => void copyLinkFor(trip, site), isPublic: true };
  if (site === 'obsidian') return { site, name: q.toObsidian, detail: q.newNote, run: () => void sendToObsidian(trip) };
  return { site: 'github', name: t.downloadSvg, detail: q.forSite(t.names.github), run: () => void downloadFor(trip) };
}

interface QuickSendProps extends Trip {
  sites: readonly SiteId[];
  places: Places;
  onClose: () => void;
}

/** The places that the person already uses, each one a click away; the last row opens them all. */
export function QuickSend({ sites, places, onClose, ...trip }: QuickSendProps) {
  const sending = usePlaces((s) => s.sending);
  const rows = sites.map((site) => rowOf(site, trip, places, sending));
  return (
    <ActionMenu label={q.label} origin="top-right" entries={[]} onClose={onClose} className="w-[290px]">
      {rows.map(({ site, name, detail, run, disabled }) => (
        <button
          key={site}
          type="button"
          role="menuitem"
          disabled={disabled}
          className={ROW}
          onClick={() => {
            onClose();
            run();
          }}
        >
          <SiteMark site={site} />
          <span className="flex min-w-0 flex-1 flex-col">
            <b className="truncate">{name}</b>
            <span className="truncate text-[11px] text-muted">{detail}</span>
          </span>
        </button>
      ))}
      <span role="separator" className="mx-3 my-1.5 block h-px bg-line" />
      <button
        type="button"
        role="menuitem"
        className={ROW}
        onClick={() => {
          onClose();
          seePlace(sites[0] ?? 'notion');
        }}
      >
        <span className="flex size-7 flex-none items-center justify-center">
          <Glyph name="more" />
        </span>
        <span className="flex-1">{q.more}</span>
      </button>
      {rows.some((row) => row.isPublic) && (
        <p className={`px-3 pt-1.5 pb-2 ${NOTE}`}>
          <strong className="font-bold text-navy">{t.publicStrong}</strong> {q.lasting}
        </p>
      )}
    </ActionMenu>
  );
}
