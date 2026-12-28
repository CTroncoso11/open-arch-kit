import { useUi } from '../../store/ui';

/** Diagrams open on the free canvas unless the person asks for the page. */
export const useFreeCanvas = (): boolean => !useUi((s) => s.pageView);
