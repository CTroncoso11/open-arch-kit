import { useRef, useState, type KeyboardEvent } from 'react';
import { initials, MAX_NAME } from '../../api/identity';
import type { PresencePeer } from '../../api/schemas';
import { useDoc } from '../../store/doc';
import { usePresence } from '../../store/presence';
import { shellTexts } from '../../../../src/i18n/shell.ts';

const MAX_CHIPS = 6;
const AVATAR = 'grid size-[26px] flex-none place-items-center rounded-full text-[11px] leading-none font-black text-[#fff] ring-2 ring-white select-none';

function peerTitle(peer: PresencePeer, here: boolean): string {
  const t = shellTexts().presence;
  const who = peer.agent ? t.agent(peer.name) : peer.name;
  return here ? who : t.elsewhere(who, peer.file ?? t.noFile);
}

/** People on the same file first, then by name. */
const byPlace =
  (file: string | undefined) =>
  (a: PresencePeer, b: PresencePeer): number =>
    Number(b.file === file) - Number(a.file === file) || a.name.localeCompare(b.name);

function RenameInput({ name, onDone }: { name: string; onDone: () => void }) {
  const closed = useRef(false);
  const finish = (value: string | undefined): void => {
    if (closed.current) return;
    closed.current = true;
    if (value !== undefined) usePresence.getState().rename(value);
    onDone();
  };
  const keys = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'Enter') finish(e.currentTarget.value);
    else if (e.key === 'Escape') finish(undefined);
  };
  return (
    <input
      autoFocus
      aria-label={shellTexts().presence.yourName}
      defaultValue={name}
      maxLength={MAX_NAME}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={(e) => finish(e.currentTarget.value)}
      onKeyDown={keys}
      className="h-9 w-36 rounded-xl border border-line bg-soft px-2.5 text-xs text-ink outline-none focus:border-brand pointer-coarse:h-11"
    />
  );
}

/**
 * Avatars of who else is on the panel (dimmed when on another file) and, with `self`, this tab's own chip, which
 * renames on click. Collaboration mode passes no `self`: the account menu is who you are there.
 */
export function PresenceChips({ self = true }: { self?: boolean }) {
  const peers = usePresence((s) => s.peers);
  const me = usePresence((s) => s.me);
  const file = useDoc((s) => s.file);
  const [editing, setEditing] = useState(false);
  const list = Object.values(peers).sort(byPlace(file));
  const shown = list.slice(0, MAX_CHIPS);
  const hidden = list.slice(MAX_CHIPS);
  if (!self && list.length === 0) return null;

  return (
    <div role="group" aria-label={shellTexts().presence.group} className="flex flex-none items-center gap-0.5 px-1">
      {list.length > 0 && (
        <ul className="flex items-center -space-x-1.5">
          {shown.map((p) => {
            const here = p.file === file;
            return (
              <li
                key={p.clientId}
                title={peerTitle(p, here)}
                aria-label={peerTitle(p, here)}
                className={`${AVATAR} ${here ? '' : 'opacity-45'}`}
                style={{ backgroundColor: p.color }}
              >
                {initials(p.name)}
              </li>
            );
          })}
          {hidden.length > 0 && (
            <li title={hidden.map((p) => p.name).join(', ')} className={`${AVATAR} bg-[#6b4a36]`}>
              +{hidden.length}
            </li>
          )}
        </ul>
      )}
      {!self ? null : editing ? (
        <RenameInput name={me.name} onDone={() => setEditing(false)} />
      ) : (
        <button
          type="button"
          title={shellTexts().presence.meTitle(me.name)}
          aria-label={shellTexts().presence.meLabel(me.name)}
          onClick={() => setEditing(true)}
          className="grid size-8 flex-none cursor-pointer place-items-center rounded-full hover:bg-ink/6 focus-visible:outline-2 focus-visible:outline-lime pointer-coarse:size-11"
        >
          <span className={AVATAR} style={{ backgroundColor: me.color }}>
            {initials(me.name)}
          </span>
        </button>
      )}
    </div>
  );
}
