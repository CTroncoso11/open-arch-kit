import { useRef, useState, type KeyboardEvent } from 'react';
import type { CloudDoc } from '../../api/cloud';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { IconButton } from '../ui/IconButton';
import { INPUT } from '../ui/TextInput';
import { Glyph } from '../ui/Glyph';
import { FORMAT_BADGE, KIND_LABEL } from '../shell/kinds';
import { KindThumb } from '../shell/ShapeThumb';
import { useMode } from '../../sync/mode';
import { MoveDocDialog } from './MoveDocDialog';
import { docHash } from './route';
import { deleteDoc, expiryLabel, managesDoc, renameDoc, ROLE_LABEL, updatedLabel, useCloud } from './state';
import { collabTexts } from '../../../../src/i18n/collab.ts';

const t = collabTexts().docs;
const common = collabTexts().common;
const BADGE = 'flex-none rounded-sm px-1 text-[9px] font-bold tracking-[.08em] uppercase';

function RenameInput({ doc, onDone }: { doc: CloudDoc; onDone: () => void }) {
  const closed = useRef(false);
  const finish = (value: string | undefined): void => {
    if (closed.current) return;
    closed.current = true;
    if (value !== undefined) void renameDoc(doc, value);
    onDone();
  };
  const keys = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'Enter') finish(e.currentTarget.value);
    else if (e.key === 'Escape') {
      e.stopPropagation();
      finish(undefined);
    }
  };
  return (
    <input
      autoFocus
      aria-label={t.newName(doc.title)}
      defaultValue={doc.title}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={(e) => finish(e.currentTarget.value)}
      onKeyDown={keys}
      className={`${INPUT} py-1`}
    />
  );
}

function DeleteDialog({ doc, onClose }: { doc: CloudDoc | undefined; onClose: () => void }) {
  return (
    <Dialog open={doc !== undefined} onClose={onClose} labelledBy="deldocttl" className="w-[min(380px,calc(100vw-24px))]">
      <div className="flex flex-col gap-3 px-5 pt-[18px] pb-4">
        <h2 id="deldocttl" className="text-[15px] font-bold text-navy">
          {t.deleteQuestion(doc?.title ?? '')}
        </h2>
        <p className="text-xs leading-normal text-muted">{t.deleteWarning}</p>
        <div className="flex justify-end gap-2">
          <Button autoFocus onClick={onClose}>
            {common.cancel}
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              if (doc) void deleteDoc(doc);
              onClose();
            }}
          >
            {t.delete}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

interface DocRowProps {
  doc: CloudDoc;
  selected: boolean;
  compact: boolean;
}

interface RowActions {
  onDelete: (doc: CloudDoc) => void;
  onMove: (doc: CloudDoc) => void;
}

function DocRow({ doc, selected, compact, onDelete, onMove }: DocRowProps & RowActions) {
  const [renaming, setRenaming] = useState(false);
  const mode = useMode((s) => s.mode);
  const teams = useCloud((s) => s.teams);
  const space = useCloud((s) => s.space);
  const guest = useCloud((s) => s.user?.kind === 'guest');
  const canRename = doc.role === 'owner' || doc.role === 'edit';
  const manages = managesDoc(doc.role, doc.team?.id, teams, mode);
  const canMove = manages && !guest && !doc.expiresAt && (teams.length > 0 || Boolean(doc.team));
  const team = doc.team && doc.team.id !== space ? doc.team : undefined;
  return (
    <li className={`flex min-w-0 items-center gap-1 border-l-[3px] pr-1.5 ${selected ? 'border-brand bg-[#fdf3ea]' : 'border-transparent hover:bg-soft'}`}>
      {renaming ? (
        <div className="flex-1 px-2.5 py-1.5">
          <RenameInput doc={doc} onDone={() => setRenaming(false)} />
        </div>
      ) : (
        <a
          href={docHash(doc.id)}
          aria-current={selected ? 'page' : undefined}
          className="flex min-w-0 flex-1 items-center gap-2.5 px-2.5 py-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand"
        >
          {!compact && <KindThumb kind={doc.kind} />}
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="flex min-w-0 items-center gap-1.5">
              <b className="truncate text-navy">{doc.title}</b>
              {!compact && <span className={`${BADGE} hidden border border-steel text-blue sm:inline`}>{KIND_LABEL[doc.kind]}</span>}
              <span className={`${BADGE} bg-soft font-mono tracking-normal normal-case text-muted`}>{FORMAT_BADGE[doc.format]}</span>
              {team && (
                <span title={t.spaceTitle(team.name)} className="max-w-[40%] flex-none truncate rounded-sm border border-[#ebc9ae] bg-[#fbeadc] px-1 text-[10px] font-bold text-blue">
                  {team.name}
                </span>
              )}
            </span>
            <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-[11px] text-muted">
              <span className="truncate">{updatedLabel(doc.updatedAt)}</span>
              <span>· {ROLE_LABEL[doc.role]}</span>
              {doc.expiresAt && <span className="rounded-full border border-[#e6d694] bg-prop-soft px-1.5 leading-4 text-[#7a6000]">{expiryLabel(doc.expiresAt)}</span>}
            </span>
          </span>
        </a>
      )}
      {canRename && !renaming && (
        <IconButton variant="ghost" label={t.rename(doc.title)} onClick={() => setRenaming(true)}>
          <Glyph name="rename" className="size-4" />
        </IconButton>
      )}
      {canMove && !renaming && (
        <IconButton variant="ghost" label={t.moveLabel(doc.title)} title={t.moveTitle} onClick={() => onMove(doc)}>
          <Glyph name="swap" className="size-4" />
        </IconButton>
      )}
      {manages && (
        <IconButton variant="ghost" label={t.deleteLabel(doc.title)} className="text-risk pointer-coarse:ml-2" onClick={() => onDelete(doc)}>
          <Glyph name="remove" className="size-4" />
        </IconButton>
      )}
    </li>
  );
}

interface DocListProps {
  docs: readonly CloudDoc[];
  current?: string;
  compact?: boolean;
}

export function DocList({ docs, current, compact = false }: DocListProps) {
  const [deleting, setDeleting] = useState<CloudDoc | undefined>(undefined);
  const [moving, setMoving] = useState<CloudDoc | undefined>(undefined);
  return (
    <>
      <ul aria-label={t.list} className={compact ? 'flex flex-col' : 'flex flex-col rounded-md border border-line bg-white p-1'}>
        {docs.map((d) => (
          <DocRow key={d.id} doc={d} selected={d.id === current} compact={compact} onDelete={setDeleting} onMove={setMoving} />
        ))}
      </ul>
      <DeleteDialog doc={deleting} onClose={() => setDeleting(undefined)} />
      <MoveDocDialog doc={moving} onClose={() => setMoving(undefined)} />
    </>
  );
}
