import type { assistServiceEs } from '../es/assist-service.js';

export const assistServiceEn: typeof assistServiceEs = {
  endedEarly: (service: string) => `The answer of ${service} was cut before its end. Ask again.`,
  overloaded: (service: string) => `${service} is overloaded right now. Wait a moment and ask again.`,
};
