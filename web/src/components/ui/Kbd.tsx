import type { ReactNode } from 'react';

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded-[3px] border border-line bg-white px-1 font-mono text-[10px] leading-4 whitespace-nowrap text-muted">{children}</kbd>;
}
