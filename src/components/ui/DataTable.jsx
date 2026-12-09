import { useMemo, useState } from "react";

// Tabela padronizada: cabeçalho fixo (sticky), ordenação por coluna e
// clique na linha para abrir o dossiê (drawer). Não muda os dados:
// apenas apresenta as linhas recebidas.
export default function DataTable({ columns = [], rows = [], onRowClick, emptyText = "Nenhum registro encontrado.", ariaLabel = "Tabela de registros" }) {
  const [sort, setSort] = useState({ key: null, dir: 1 });
  const sorted = useMemo(() => {
    if (!sort.key) return rows;
    const col = columns.find((c) => c.key === sort.key);
    const get = col?.sortValue || ((row) => row[sort.key]);
    return [...rows].sort((a, b) => {
      const va = get(a);
      const vb = get(b);
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      if (typeof va === "number" && typeof vb === "number") return (va - vb) * sort.dir;
      return String(va).localeCompare(String(vb), "pt-BR") * sort.dir;
    });
  }, [rows, sort, columns]);

  if (!rows.length) return <div className="ds-empty">{emptyText}</div>;

  return (
    <div className="ds-table-scroll">
      <table className="ds-table" aria-label={ariaLabel}>
        <thead>
          <tr>
            {columns.map((col) => (
              <th key={col.key} scope="col">
                {col.sortable === false ? (
                  col.label
                ) : (
                  <button
                    type="button"
                    className="ds-sort-btn"
                    onClick={() =>
                      setSort((s) => ({ key: col.key, dir: s.key === col.key ? -s.dir : 1 }))
                    }
                    aria-sort={sort.key === col.key ? (sort.dir === 1 ? "ascending" : "descending") : "none"}
                  >
                    {col.label} {sort.key === col.key ? (sort.dir === 1 ? "▲" : "▼") : ""}
                  </button>
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((row, i) => (
            <tr
              key={row.id ?? row.key ?? i}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              className={onRowClick ? "ds-row-clickable" : undefined}
              tabIndex={onRowClick ? 0 : undefined}
              onKeyDown={onRowClick ? (e) => { if (e.key === "Enter") onRowClick(row); } : undefined}
            >
              {columns.map((col) => (
                <td key={col.key} className={col.numeric ? "tabular-nums" : undefined}>
                  {col.render ? col.render(row) : String(row[col.key] ?? "—")}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
