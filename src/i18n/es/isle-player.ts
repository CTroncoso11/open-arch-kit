export const islePlayerEs = {
  step: (index: number, count: number) => `${index} de ${count}`,
  repeat: 'Repetir',
  speed: (times: string) => `Velocidad: ${times}`,
  times: (speed: number) => `${String(speed).replace('.', ',')}×`,
  more: 'Mostrar las opciones',
  less: 'Ocultar las opciones',
};
