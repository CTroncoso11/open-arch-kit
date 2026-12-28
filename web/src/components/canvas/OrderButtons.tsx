import { useEditable } from '../../store/doc';
import { useSelection } from '../../store/selection';
import { Glyph } from '../ui/Glyph';
import { STACK_ACTIONS, stackEnabled, stackSelection, stackTitle } from './stack-actions';

interface Props {
  className: string;
  buttonClass: string;
}

/** The four order buttons; a mouse press does not take the keyboard away from the canvas. */
export function OrderButtons({ className, buttonClass }: Props) {
  const selection = useSelection((s) => s.selection);
  const editable = useEditable();
  return (
    <div className={className}>
      {STACK_ACTIONS.map((action) => (
        <button
          key={action.command}
          type="button"
          title={stackTitle(action)}
          aria-label={action.label}
          disabled={!stackEnabled(action.command, selection, editable)}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => void stackSelection(action.command)}
          className={buttonClass}
        >
          <Glyph name={action.command} />
        </button>
      ))}
    </div>
  );
}
