export const assistServiceEs = {
  endedEarly: (service: string) => `La respuesta de ${service} se cortó antes de terminar. Pídelo de nuevo.`,
  overloaded: (service: string) => `${service} está saturado ahora mismo. Espera un momento y pídelo de nuevo.`,
};
