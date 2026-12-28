/** What a row says of a datum: its name, and where it is used in up to two lines. */
export function RowText({ name, about }: { name: string; about: string }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col">
      <span data-name className="truncate text-[14px] font-bold">
        {name}
      </span>
      <span className="line-clamp-2 text-pretty text-[13px] leading-[1.3] break-words text-muted">{about}</span>
    </span>
  );
}
