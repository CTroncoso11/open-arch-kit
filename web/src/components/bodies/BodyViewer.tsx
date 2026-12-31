import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { bodiesPanelTexts } from '../../../../src/i18n/bodies-panel.ts';
import { contentTypeOf, problemOf } from 'oak-format/engine/model/data/body/content.js';
import { diffBodies } from '../../../../src/model/data/body/diff.ts';
import { compact, readBody } from 'oak-format/engine/model/data/body/read.js';
import type { BodyView } from 'oak-format/engine/model/data/body/types.js';
import type { Body } from 'oak-format/engine/model/data/types.js';
import { uiLang } from 'oak-format/engine/i18n/lang.js';
import { Button, TOUCH_TARGET } from '../ui/Button';
import { Glyph } from '../ui/Glyph';
import { docPlace, useDoc } from '../../store/doc';
import { byteSize, coveredText, hasSecrets, shownTable, uncovered } from './body-view';
import type { StyleLevel } from '../styles/look';
import { BodyChanges } from './BodyChanges';
import { BodyEditor } from './BodyEditor';
import { bodyKey, dropUntouched, followed, isOvertaken, useBodyDrafts, writeDraft } from './drafts';
import { BodyRows } from './BodyRows';
import { BodyTree } from './BodyTree';
import { CodeLines } from './CodeLines';
import { ProblemCard } from './ProblemCard';

const TABS = ['text', 'tree', 'table', 'changes', 'problem', 'graphql'] as const;
type Tab = (typeof TABS)[number];

interface BodyViewerProps {
  body: Body;
  /** Which body of the document it is: what is written waits for it when the person goes to another place. */
  name?: string;
  level?: StyleLevel | undefined;
  /** Without it the body cannot be edited. False when the document did not take the text: the editor keeps it. */
  onChange?: (text: string) => boolean | void;
  compareWith?: Body;
}

function Variables({ view, revealed }: { view: BodyView; revealed: boolean }) {
  const node = view.tree.children?.find((child) => child.key === 'variables');
  if (!node) return null;
  return (
    <div className="border-t border-line p-2.5 text-xs">
      <p className="m-0 mb-1 text-muted">{bodiesPanelTexts().variables}</p>
      <code className="font-mono break-all">{compact(revealed ? uncovered(node) : node, true).slice(0, 2_000)}</code>
    </div>
  );
}

export function BodyViewer({ body, name, level, onChange, compareWith }: BodyViewerProps) {
  const texts = bodiesPanelTexts();
  const id = useId();
  const [picked, setPicked] = useState<Tab>('text');
  const [revealed, setRevealed] = useState(false);
  const key = bodyKey(useDoc(docPlace), name ?? id, level);
  const kept = useBodyDrafts((s) => s.drafts[key]);
  const draft = kept && followed(kept, body);
  const [copied, setCopied] = useState<'copied' | 'copyFailed'>();
  const head = useRef<HTMLElement>(null);
  useEffect(() => () => dropUntouched(key), [key]);
  const view = useMemo(() => readBody(body), [body]);
  const other = useMemo(() => (compareWith ? readBody(compareWith) : undefined), [compareWith]);
  const changes = useMemo(() => (compareWith ? diffBodies(compareWith, body) : undefined), [compareWith, body]);
  const problem = useMemo(() => problemOf(body), [body]);
  const read = 'problem' in view ? undefined : view;

  const present: Readonly<Record<Tab, boolean>> = {
    text: true,
    tree: read?.tree.children !== undefined,
    table: read?.table !== undefined,
    changes: changes !== undefined,
    problem: problem !== undefined,
    graphql: read?.graphql !== undefined,
  };
  const tabs = TABS.filter((tab) => present[tab]);
  const tab = present[picked] ? picked : 'text';
  const secrets = hasSecrets(view.tokens) || (other !== undefined && hasSecrets(other.tokens));
  const covered = secrets && !revealed;

  // The editor shows the private values, so it waits until they are asked for again.
  const editing = draft !== undefined && onChange !== undefined && !covered;
  const wasEditing = useRef(false);
  useEffect(() => {
    // Without the editor, which is taller, the body can be out of sight.
    if (wasEditing.current && !editing) head.current?.scrollIntoView?.({ block: 'nearest' });
    wasEditing.current = editing;
  }, [editing]);

  const move = (e: KeyboardEvent<HTMLDivElement>): void => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (step === 0) return;
    e.preventDefault();
    const next = tabs[(tabs.indexOf(tab) + step + tabs.length) % tabs.length] ?? 'text';
    setPicked(next);
    e.currentTarget.querySelector<HTMLElement>(`[data-tab="${next}"]`)?.focus();
  };
  const copy = (): void => {
    const text = covered ? coveredText(view.tokens) : body.text;
    void Promise.resolve(navigator.clipboard?.writeText(text) ?? Promise.reject(new Error('clipboard'))).then(
      () => setCopied('copied'),
      () => setCopied('copyFailed'),
    );
  };

  return (
    <section aria-label={body.title ?? texts.root} className="flex min-w-0 flex-col rounded-[13px] bg-white text-ink">
      <header ref={head} className="flex min-w-0 flex-col gap-1.5 border-b border-line p-2">
        {body.title !== undefined && <h3 className="m-0 text-[13px] font-bold break-words">{body.title}</h3>}
        <p data-head className="m-0 font-mono text-[11px] leading-4 break-words">
          <span className="text-[#8c3a12] dark:text-[#ff9a66]">Content-Type:</span> {contentTypeOf(body)}
          <span className="text-muted"> · {texts.bytes(byteSize(body.text).toLocaleString(uiLang()))}</span>
        </p>
        <div className="flex flex-wrap gap-1.5">
          {secrets && (
            <Button aria-pressed={revealed} onClick={() => setRevealed(!revealed)}>
              <Glyph name={revealed ? 'unlock' : 'lock'} className="size-4" />
              {revealed ? texts.hide : texts.reveal}
            </Button>
          )}
          <Button onClick={copy} onBlur={() => setCopied(undefined)}>
            {texts.copy}
          </Button>
          {onChange && !editing && (
            <Button disabled={covered} title={covered ? texts.editLocked : undefined} onClick={() => writeDraft(key, { start: body.text, text: body.text })}>
              {texts.edit}
            </Button>
          )}
          <span role="status" className="self-center text-[11px] text-muted">
            {copied && texts[copied]}
          </span>
        </div>
        {onChange && covered && <p className="m-0 text-[11px] text-muted">{texts.editLocked}</p>}
      </header>
      {editing ? (
        <BodyEditor
          body={body}
          text={draft.text}
          isOvertaken={isOvertaken(draft, body)}
          onText={(text) => writeDraft(key, { ...draft, text })}
          onChoose={(which) => writeDraft(key, { start: body.text, text: which === 'mine' ? draft.text : body.text })}
          onSave={() => {
            if (draft.text === body.text || onChange(draft.text) !== false) writeDraft(key, undefined);
          }}
          onCancel={() => writeDraft(key, undefined)}
        />
      ) : (
        <>
          <div role="tablist" aria-label={texts.views} className="flex flex-wrap gap-0.5 border-b border-line px-1.5 pt-1.5" onKeyDown={move}>
            {tabs.map((name) => (
              <button
                key={name}
                type="button"
                role="tab"
                data-tab={name}
                id={`${id}-${name}`}
                aria-selected={name === tab}
                aria-controls={`${id}-panel`}
                tabIndex={name === tab ? 0 : -1}
                onClick={() => setPicked(name)}
                className={`cursor-pointer border-b-2 px-2 py-1 text-xs focus-visible:outline-2 focus-visible:outline-brand ${TOUCH_TARGET} ${name === tab ? 'border-action font-bold text-action' : 'border-transparent text-muted hover:text-ink'}`}
              >
                {texts.tabs[name]}
              </button>
            ))}
          </div>
          <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${tab}`} tabIndex={0} className="max-h-[55vh] min-h-24 overflow-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand">
            {'problem' in view && tab === 'text' && (
              <p role="alert" className="m-0 border-b border-line bg-risk-soft px-2.5 py-1.5 text-xs text-risk">
                {view.line === undefined ? texts.problems[view.problem] : texts.errorAt(view.line, texts.problems[view.problem])}
              </p>
            )}
            {tab === 'text' && <CodeLines lines={view.tokens} revealed={revealed} {...('problem' in view && view.line !== undefined ? { errorLine: view.line } : {})} />}
            {tab === 'tree' && read && <BodyTree tree={read.tree} revealed={revealed} />}
            {tab === 'table' && read?.table && <BodyRows table={shownTable(read.table, read.tree, revealed)} />}
            {tab === 'changes' && changes && <BodyChanges changes={changes} revealed={revealed} />}
            {tab === 'problem' && problem && <ProblemCard problem={problem} />}
            {tab === 'graphql' && read?.graphql && (
              <>
                <CodeLines lines={read.graphql} revealed={revealed} />
                <Variables view={read} revealed={revealed} />
              </>
            )}
          </div>
        </>
      )}
    </section>
  );
}
