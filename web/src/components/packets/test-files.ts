export const BOX_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M3 3h18v18H3Z" fill="#c33c00"/></svg>';
export const DOT_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="6"/></svg>';

export const svgFile = (name: string, svg: string): File => new File([svg], name, { type: 'image/svg+xml' });
