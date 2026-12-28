import { bodiesPanelTexts } from '../../../../src/i18n/bodies-panel.ts';
import { Button } from '../ui/Button';

export function ShowMore({ rest, onClick }: { rest: number; onClick: () => void }) {
  if (rest <= 0) return null;
  return (
    <Button variant="ghost" className="m-1 self-start" onClick={onClick}>
      {bodiesPanelTexts().more(rest)}
    </Button>
  );
}
