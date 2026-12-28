/** Replaces the text-export module in the export lab, which only calls the panel's PDF export path. */
export function documentFile(): never {
  throw new Error('the export lab does not call documentFile');
}
