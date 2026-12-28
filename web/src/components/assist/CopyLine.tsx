import { useState } from 'react';
import { copyText } from '../../export/clipboard';
import { useAction } from '../cloud/useAction';
import { Button } from '../ui/Button';
import { Line } from './marks';
import { collabTexts } from '../../../../src/i18n/collab.ts';

interface CopyLineProps {
  label: string;
  text: string;
  onCopied?: () => void;
}

/** One line to paste somewhere else, with its button. */
export function CopyLine({ label, text, onCopied }: CopyLineProps) {
  const [copied, setCopied] = useState(false);
  const { busy, error, run } = useAction();
  const copy = (): void =>
    void run(async () => {
      await copyText(text);
      setCopied(true);
      onCopied?.();
    });
  return (
    <>
      <div className="flex items-center gap-3 rounded-md border border-line bg-soft py-2 pr-2 pl-3">
        <code aria-label={label} className="min-w-0 flex-1 font-mono text-[12px] break-words">
          {text}
        </code>
        <Button variant="primary" disabled={busy} onClick={copy}>
          <Line name={copied ? 'check' : 'copy'} className="size-3.5" />
          {copied ? collabTexts().agentSetup.copied : collabTexts().common.copy}
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-risk">
          {error}
        </p>
      )}
    </>
  );
}
