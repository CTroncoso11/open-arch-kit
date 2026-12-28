import claude from 'simple-icons/icons/claude.svg?raw';
import deepseek from 'simple-icons/icons/deepseek.svg?raw';
import gemini from 'simple-icons/icons/googlegemini.svg?raw';
import openrouter from 'simple-icons/icons/openrouter.svg?raw';

export const pathOf = (svg: string): string => /\sd="([^"]+)"/.exec(svg)?.[1] ?? '';

const BRANDS = {
  anthropic: pathOf(claude),
  gemini: pathOf(gemini),
  deepseek: pathOf(deepseek),
  openrouter: pathOf(openrouter),
} as const;

const isBrand = (id: string): id is keyof typeof BRANDS => id in BRANDS;

const LINES = {
  check: 'M5 12.5l4.5 4.5L19 7.5',
  alert: 'M12 4l9 16H3zM12 10v4.5M12 17.2v.3',
  close: 'M6 6l12 12M18 6L6 18',
  external: 'M14 5h5v5M19 5l-8 8M11 6H5v13h13v-6',
  eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 9.2a2.8 2.8 0 100 5.6 2.8 2.8 0 000-5.6z',
  eyeOff: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM4 20L20 4',
  copy: 'M9 9h10v11H9zM15 9V4H5v11h4',
  terminal: 'M3 5h18v14H3zM7 9.5l3 2.5-3 2.5M12.5 15H17',
  sliders: 'M4 8h9M17 8h3M4 16h3M11 16h9M15 5.8a2.2 2.2 0 100 4.4 2.2 2.2 0 000-4.4zM9 13.8a2.2 2.2 0 100 4.4 2.2 2.2 0 000-4.4z',
  chat: 'M4 5h16v11h-8l-5 4v-4H4z',
  picture: 'M4 5h16v14H4zM4 16l4.5-4.5 4 4 2.5-2.5 5 5M15.5 8.2a1.3 1.3 0 100 2.6 1.3 1.3 0 000-2.6z',
} as const;

export function Line({ name, className = 'size-4' }: { name: keyof typeof LINES; className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className={`flex-none fill-none stroke-current ${className}`} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={LINES[name]} />
    </svg>
  );
}

/** The mark of a service or an agent, in the color of the text. OpenAI does not let icon sets carry its logo: it gets its initial. */
export function Mark({ id, className = 'size-5' }: { id: string; className?: string }) {
  if (isBrand(id)) {
    return (
      <svg aria-hidden viewBox="0 0 24 24" className={`flex-none fill-current ${className}`}>
        <path d={BRANDS[id]} />
      </svg>
    );
  }
  if (id === 'other') return <Line name="sliders" className={className} />;
  return (
    <svg aria-hidden viewBox="0 0 24 24" className={`flex-none fill-none stroke-current ${className}`} strokeWidth="3">
      <circle cx="12" cy="12" r="8.5" />
    </svg>
  );
}
