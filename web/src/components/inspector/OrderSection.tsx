import { buttonClass } from '../ui/Button';
import { OrderButtons } from '../canvas/OrderButtons';
import { Section } from './InspectorParts';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';

const texts = inspectorTexts();

/** Icon row with the four order commands of the selected nodes or shapes. */
export function OrderSection() {
  return (
    <Section id="order" title={texts.common.order}>
      <OrderButtons className="flex gap-1.5" buttonClass={buttonClass('default', false, 'grid h-7 w-9 place-items-center px-0 disabled:opacity-40')} />
    </Section>
  );
}
