/** What is said when a table goes to a box, besides where it is now. */
export const dataPressesEs = {
  tableInstead: (name: string, box: string, before: string) => `${box} muestra ${name} en lugar de ${before}.`,
  tableReplaced: (name: string) => `Esta página tiene su propia tabla ${name}, y sus cajas muestran esa.`,
};
