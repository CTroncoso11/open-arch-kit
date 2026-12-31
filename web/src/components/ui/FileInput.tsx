interface FileInputProps {
  id: string;
  accept: string;
  /** The file that was chosen; closing the window of the system without one says nothing. */
  onFile: (file: File) => void;
}

/** The field that opens the files of the computer. */
export function FileInput({ id, accept, onFile }: FileInputProps) {
  return (
    <input
      id={id}
      type="file"
      accept={accept}
      onChange={(e) => {
        const file = e.target.files?.[0];
        if (file) onFile(file);
      }}
      className="text-xs text-muted file:mr-2 file:cursor-pointer file:rounded file:border file:border-line file:bg-white file:px-2.5 file:py-1 file:text-xs file:text-blue hover:file:bg-soft"
    />
  );
}
