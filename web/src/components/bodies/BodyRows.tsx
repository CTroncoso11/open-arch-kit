import { useState } from 'react';
import type { BodyTable } from 'oak-format/engine/model/data/body/types.js';
import { ShowMore } from './ShowMore';

const PAGE = 100;

export function BodyRows({ table }: { table: BodyTable }) {
  const [limit, setLimit] = useState(PAGE);
  return (
    <div className="flex flex-col">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr>
              {table.columns.map((column) => (
                <th key={column} scope="col" className="border-b border-line bg-soft px-2 py-1.5 text-left font-bold whitespace-nowrap">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.slice(0, limit).map((row, r) => (
              <tr key={r} className="border-t border-line">
                {row.map((cell, c) => (
                  <td key={c} className="max-w-[240px] truncate px-2 py-1 font-mono" title={cell.slice(0, 300)}>
                    {cell.slice(0, 300)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ShowMore rest={table.rows.length - limit} onClick={() => setLimit(limit + PAGE * 5)} />
    </div>
  );
}
