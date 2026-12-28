import { NewDiagramDialog } from './NewDiagramDialog';
import { createFile } from './start/templates';

/** «Nuevo diagrama» in a folder: a starter or a template becomes a new file. */
export const NewFileDialog = ({ open, onClose }: { open: boolean; onClose: () => void }) => <NewDiagramDialog open={open} onClose={onClose} create={createFile} first="flow" />;
