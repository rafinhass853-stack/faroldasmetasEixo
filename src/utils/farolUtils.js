// Utilitários puros extraídos de App.jsx — mesmo comportamento, sem
// nenhuma regra de negócio alterada.
export const fmt = (value) => Number(value || 0).toLocaleString("pt-BR");

export const initials = (name) =>
  String(name || "")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((x) => x[0] || "")
    .join("")
    .toUpperCase();

export const hash = (value) => {
  let h = 2166136261;
  for (const char of String(value)) {
    h ^= char.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
};

export const normalize = (value) =>
  String(value ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

export function parsePasted(text) {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((line) => line.trim() !== "");
  if (lines.length < 2) return { headers: [], rows: [] };
  const first = lines[0];
  const delimiter = first.includes("\t") ? "\t" : first.includes(";") ? ";" : ",";
  const split = (line) => {
    const cells = [];
    let current = "";
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      if (char === '"') {
        if (quoted && line[i + 1] === '"') {
          current += '"';
          i++;
        } else quoted = !quoted;
      } else if (char === delimiter && !quoted) {
        cells.push(current.trim());
        current = "";
      } else current += char;
    }
    cells.push(current.trim());
    return cells;
  };
  const headers = split(lines[0]).map((h, i) => h || `Coluna ${i + 1}`);
  const rows = lines
    .slice(1)
    .map(split)
    .filter((cells) => cells.some((v) => v !== ""))
    .map((cells) => {
      const row = {};
      headers.forEach((header, i) => {
        row[header] = cells[i] ?? "";
      });
      return row;
    });
  return { headers, rows };
}

export function rowKey(row, index) {
  const keyHeader = Object.keys(row).find((k) =>
    ["ait", "numero ait", "nº ait", "id", "codigo", "código"].includes(normalize(k)),
  );
  const keyValue = keyHeader ? String(row[keyHeader] ?? "").trim() : "";
  return keyValue ? hash("key:" + keyValue) : hash(JSON.stringify(row) + ":" + index);
}
