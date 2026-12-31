import { create } from 'zustand';
import type { StyleLevel } from '../styles/look';

export interface OpenElement {
  name: string;
  level: StyleLevel;
}

/** The element in the drawing view. */
export const useElementEditor = create<{ open: OpenElement | undefined }>()(() => ({ open: undefined }));

export const drawElement = (open: OpenElement): void => useElementEditor.setState({ open });
export const closeElement = (): void => useElementEditor.setState({ open: undefined });
