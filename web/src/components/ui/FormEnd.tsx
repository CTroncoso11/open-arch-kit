import { Button } from './Button';

interface FormEndProps {
  error: string;
  cancel: string;
  onCancel: () => void;
  submit: string;
  disabled: boolean;
}

/** The end of the form of a dialog, in two columns: what went wrong, and the buttons. */
export function FormEnd({ error, cancel, onCancel, submit, disabled }: FormEndProps) {
  return (
    <>
      <p role="alert" className="col-span-2 min-h-4 text-xs whitespace-pre-wrap text-risk">
        {error}
      </p>
      <div className="col-span-2 flex justify-end gap-2">
        <Button onClick={onCancel}>{cancel}</Button>
        <Button type="submit" variant="primary" disabled={disabled}>
          {submit}
        </Button>
      </div>
    </>
  );
}
