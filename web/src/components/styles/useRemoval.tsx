import { useRef, useState, type ReactNode } from 'react';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';
import { usesLeftBy } from '../../../../src/model/look/edit.ts';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { runUi } from '../../commands/run';
import { IconButton } from '../ui/IconButton';
import { Glyph } from '../ui/Glyph';
import { placesOf, styleName, type PanelLevel } from './look';
import { RemoveConfirm } from './RemoveConfirm';

const texts = inspectorTexts().styles;
/** The command of each kind of definition, and what it calls to delete one. */
const REMOVES = {
  styles: ['style_rule', 'remove_style'],
  colors: ['style_rule', 'remove_color'],
  packets: ['packet_define', 'remove_packet'],
  icons: ['packet_define', 'remove_icon'],
  motions: ['motion_define', 'remove'],
  values: ['value_define', 'remove'],
  templates: ['template_define', 'remove'],
  transitions: ['transition_define', 'remove'],
  effects: ['effect_define', 'remove'],
} as const;

interface RemovalProps {
  kind: keyof typeof REMOVES;
  file: JsonObject;
  level: PanelLevel;
  paged: boolean;
  /** Its button is gone: the keyboard needs another place. */
  onRemoved?: () => void;
}

interface Removal {
  button: (name: string) => ReactNode;
  /** The question, while the name in use waits for an answer. */
  question: (name: string) => ReactNode;
}

/** The delete button of each row of a list: what is in use asks first and says where. */
export function useRemoval({ kind, file, level, paged, onRemoved }: RemovalProps): Removal {
  const [asking, setAsking] = useState<string>();
  const buttons = useRef(new Map<string, HTMLButtonElement | null>());
  const shown = (name: string): string => (kind === 'styles' ? styleName(name) : name);
  const usesOf = (name: string) => usesLeftBy(file, level.place.at, kind, name);
  const remove = (name: string, force: boolean): void => {
    setAsking(undefined);
    const [command, action] = REMOVES[kind];
    if (runUi(command, { action, name, ...(paged ? { level: level.level } : {}), ...(force ? { force } : {}) }, { keepSelection: true }).changed) onRemoved?.();
  };
  const cancel = (name: string): void => {
    setAsking(undefined);
    buttons.current.get(name)?.focus();
  };
  return {
    button: (name) => (
      <IconButton
        variant="ghost"
        label={texts.remove(shown(name))}
        ref={(button) => {
          buttons.current.set(name, button);
        }}
        onClick={() => (usesOf(name).length > 0 ? setAsking(name) : remove(name, false))}
      >
        <Glyph name="remove" className="size-4" />
      </IconButton>
    ),
    question: (name) => asking === name && <RemoveConfirm name={shown(name)} places={placesOf(file, usesOf(name))} onRemove={() => remove(name, true)} onCancel={() => cancel(name)} />,
  };
}
