import type { UserKind } from '../../../api/cloud';
import { initials } from '../../../api/identity';
import { usePopup } from '../../../store/popup';
import { isReadOnlyRole, type ReadOnlyRole } from '../../../sync/status';
import { collabTexts } from '../../../../../src/i18n/collab.ts';
import { islesTexts } from '../../../../../src/i18n/isles.ts';
import { useDocRole } from '../../cloud/doc-actions';
import { useCloud, useCollab } from '../../cloud/state';
import { ActionMenu, ROW, type MenuEntry } from '../../ui/ActionMenu';
import { Glyph } from '../../ui/Glyph';
import { controlClass } from '../../ui/Isle';
import { pick, useHomeActions } from '../actions/home';

const t = collabTexts().bar;

const USER_KIND: Record<UserKind, string> = { local: t.local, guest: t.guest, google: t.google };

const LIMITED_ROLE: Record<ReadOnlyRole, { label: string; title: string }> = {
  view: { label: t.viewOnly, title: t.viewOnlyTitle },
  comment: { label: t.commentOnly, title: t.commentOnlyTitle },
};

export const MenuLine = () => <span role="separator" className="mx-3 my-1.5 block h-px bg-line" />;

/** Says that this diagram can only be read, or only commented. */
export function RoleChip() {
  const role = useDocRole();
  if (!role || !isReadOnlyRole(role)) return null;
  return (
    <span role="note" title={LIMITED_ROLE[role].title} className="mx-1 flex-none rounded-full border border-line bg-soft px-2 py-0.5 text-[11px] font-bold whitespace-nowrap text-muted">
      {LIMITED_ROLE[role].label}
    </span>
  );
}

export function WhoAmI() {
  const user = useCloud((s) => s.user);
  const role = useDocRole();
  if (!user) return null;
  return (
    <div role="presentation" className="flex min-w-0 flex-col px-3 py-1.5">
      <b className="truncate text-[13px]">{user.name}</b>
      <span className="text-[11px] text-muted">
        {USER_KIND[user.kind]}
        {role && isReadOnlyRole(role) ? ` · ${t.inThisDiagram(LIMITED_ROLE[role].label.toLowerCase())}` : ''}
      </span>
    </div>
  );
}

/** Connect the assistant, tokens, leaving and deleting the account, as rows of a menu. */
export function AccountRows({ onClose }: { onClose: () => void }) {
  const actions = useHomeActions();
  return pick(actions, ['connect', 'tokens', 'exit', 'account'])
    .filter((action) => !action.hidden)
    .map((action) => (
      <button
        key={action.id}
        type="button"
        role="menuitem"
        data-action={action.id}
        title={action.id === 'tokens' ? t.tokensTitle : undefined}
        className={ROW}
        onClick={() => {
          onClose();
          action.run();
        }}
      >
        <Glyph name={action.glyph} />
        <span className="flex-1">{action.name}</span>
      </button>
    ));
}

/** The session user's photo and its menu; only with a server that has sessions. `entries` go above the account rows. */
export function AccountMenu({ entries = [] }: { entries?: readonly MenuEntry[] }) {
  const user = useCloud((s) => s.user);
  const collab = useCollab();
  const { open, close, toggle, root } = usePopup('account');
  if (!collab || !user) return null;
  return (
    <div ref={root} className="flex flex-none">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t.accountOf(user.name)}
        data-tip={`${user.name} · ${USER_KIND[user.kind]}`}
        onClick={toggle}
        className={controlClass('isle', open, 'px-1.5')}
      >
        {user.avatar ? (
          <img src={user.avatar} alt="" className="size-7 rounded-full" />
        ) : (
          <span aria-hidden className="grid size-7 place-items-center rounded-full bg-[#ffe0b8] text-xs font-black text-[#1e1a16]">
            {initials(user.name)}
          </span>
        )}
      </button>
      {open && (
        <ActionMenu label={islesTexts().popups.account} origin="top-right" entries={entries} onClose={close} header={<WhoAmI />} className="w-[250px]">
          <MenuLine />
          <AccountRows onClose={close} />
        </ActionMenu>
      )}
    </div>
  );
}
