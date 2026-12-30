"use client";

import { useState, type ReactNode } from "react";
import styles from "./sort.module.css";

type Field = string | number;
type Value = number | string | null | undefined;
type Options = { ascending?: boolean; className?: string; title?: string; label?: string };
const names = new Intl.Collator("en-GB", { numeric: true, sensitivity: "base" });

// Sort raw values before pagination. Unavailable values stay last in both
// directions, and tied rows retain their incoming order (e.g. league rank).
export function useSort<K extends Field = Field>(initial?: K, ascending = false) {
  const [{ key, asc }, setOrder] = useState({ key: initial, asc: ascending });
  const direction = (field: K) => key === field ? (asc ? "ascending" : "descending") : undefined;
  function order<T>(rows: readonly T[], value: (row: T, field: K) => Value) {
    if (key === undefined) return rows;
    return rows.toSorted((a,b) => {
      const x = value(a,key), y = value(b,key);
      if (x == null || y == null) return Number(x == null) - Number(y == null);
      const diff = typeof x === "number" && typeof y === "number" ? x-y : names.compare(String(x),String(y));
      return asc ? diff : -diff;
    });
  }
  function button(field: K, text: ReactNode, opts: Options = {}) {
    const next = key === field ? !asc : !!opts.ascending;
    return <button type="button" className={styles.sort} data-direction={direction(field)}
      aria-label={opts.label}
      title={[opts.title, direction(field) && "Sorted " + direction(field), next ? "Sort ascending" : "Sort descending"].filter(Boolean).join(" · ")}
      onClick={() => setOrder({key:field,asc:next})}><span>{text}</span></button>;
  }
  function header(field: K, text: ReactNode, opts: Options = {}) {
    return <th key={field} scope="col" className={opts.className} aria-sort={direction(field)}>{button(field,text,opts)}</th>;
  }
  return { key, asc, order, button, header, direction };
}

// Server-rendered tables supply their formatted rows and the underlying
// values separately. No parsing currency, rounded percentages or JSX text.
type Column = { text: string; ascending?: boolean; className?: string };
export function SortableRows({ columns, rows, headClass, rowClass, bodyClass }: {
  columns: Column[];
  rows: { values: Value[]; cells: ReactNode }[];
  headClass?: string;
  rowClass?: string;
  bodyClass?: string;
}) {
  const sort = useSort<number>();
  return <>
    <thead className={headClass ?? "text-xs text-chalk-3"}>
      <tr className={rowClass ?? "border-b border-line text-right"}>
        {columns.map((c,i) => sort.header(i,c.text,{ ascending:c.ascending, className:c.className ?? "font-normal" }))}
      </tr>
    </thead>
    <tbody className={bodyClass}>
      {sort.order(rows, (row,i) => row.values[i]).map(row => row.cells)}
    </tbody>
  </>;
}
