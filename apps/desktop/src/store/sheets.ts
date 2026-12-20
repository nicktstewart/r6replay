// Spreadsheet files written in the app, with no library: a .zip writer (deflate from the browser's own
// CompressionStream), an .xlsx writer (Office Open XML SpreadsheetML, the parts Excel, Google Sheets, LibreOffice and
// Numbers all read) and RFC 4180 CSV. Used by the stats export (store/stats.ts, docs/STATS.md).
import { jstSerial, jstText, type Fmt, type Value } from './stats';

// ------------------------------------------------------------------ zip

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(b: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
async function deflateRaw(b: Uint8Array): Promise<Uint8Array | null> {
  try {
    return new Uint8Array(await new Response(new Blob([b as BlobPart]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
  } catch { return null; } // a browser without deflate-raw: the file is stored as it is
}

export type ZipEntry = { name: string; data: Blob | Uint8Array | string };

/** A .zip of the entries (deflated where the browser can, else stored), dated now. */
export async function zip(entries: ZipEntry[]): Promise<Blob> {
  const enc = new TextEncoder();
  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const parts: BlobPart[] = [], central: Uint8Array[] = [];
  let offset = 0;
  for (const e of entries) {
    const raw = typeof e.data === 'string' ? enc.encode(e.data) : e.data instanceof Blob ? new Uint8Array(await e.data.arrayBuffer()) : e.data;
    const deflated = await deflateRaw(raw);
    const method = deflated && deflated.length < raw.length ? 8 : 0;
    const body = method ? deflated! : raw;
    const name = enc.encode(e.name), crc = crc32(raw);
    const head = (sig: number, extra: number) => {
      const h = new DataView(new ArrayBuffer(extra));
      h.setUint32(0, sig, true);
      return h;
    };
    const lh = head(0x04034b50, 30 + name.length);
    lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, method, true);
    lh.setUint16(10, dosTime, true); lh.setUint16(12, dosDate, true);
    lh.setUint32(14, crc, true); lh.setUint32(18, body.length, true); lh.setUint32(22, raw.length, true);
    lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
    const lb = new Uint8Array(lh.buffer); lb.set(name, 30);
    const ch = head(0x02014b50, 46 + name.length);
    ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, method, true);
    ch.setUint16(12, dosTime, true); ch.setUint16(14, dosDate, true);
    ch.setUint32(16, crc, true); ch.setUint32(20, body.length, true); ch.setUint32(24, raw.length, true);
    ch.setUint16(28, name.length, true);
    ch.setUint32(42, offset, true);
    const cb = new Uint8Array(ch.buffer); cb.set(name, 46);
    parts.push(lb, body as BlobPart);
    central.push(cb);
    offset += lb.length + body.length;
  }
  const size = central.reduce((s, c) => s + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true);
  end.setUint32(12, size, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central as BlobPart[], end.buffer], { type: 'application/zip' });
}

// ------------------------------------------------------------------ values

const round = (v: number, digits: number) => { const f = 10 ** digits; return Math.round(v * f) / f; };

/** A value as CSV text: dates as "YYYY-MM-DD HH:MM" (JST), ratios as fractions (0.6543), nothing as empty. */
function csvText(v: Value, fmt: Fmt): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return '';
    if (fmt === 'date') return jstText(v);
    return String(fmt === 'int' ? v : round(v, 4));
  }
  // a name that starts like a formula would run as one in Excel (CSV injection): keep it text
  return /^[=+\-@\t\r]/u.test(v) ? `'${v}` : v;
}
const quote = (s: string) => (/[",\r\n]/u.test(s) || /^\s|\s$/u.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

export type Sheet = {
  name: string;
  /** column keys (the header row) and formats */
  columns: { key: string; fmt: Fmt }[];
  /** a cell: a value, a formula ({ f }) or a bold heading in a plain sheet ({ h }) */
  rows: (Value | { f: string } | { h: string })[][];
  /** freeze the header row and this many columns */
  freeze?: number;
  filter?: boolean;
  /** column widths in characters (else from the header and the values) */
  widths?: number[];
  /** a sheet of text, not a table: no header row style */
  plain?: boolean;
};

/** CSV: UTF-8 with a byte order mark (Excel then reads Japanese names correctly), comma-separated, CRLF, RFC 4180. */
export function csv(s: Sheet): Blob {
  const lines = [s.columns.map((c) => quote(c.key)).join(',')];
  for (const r of s.rows) lines.push(r.map((v, i) => quote(csvText(v && typeof v === 'object' ? ('h' in v ? v.h : null) : v, s.columns[i]?.fmt ?? 'text'))).join(','));
  return new Blob(['\uFEFF', lines.join('\r\n'), '\r\n'], { type: 'text/csv;charset=utf-8' });
}

// ------------------------------------------------------------------ xlsx

const esc = (s: string) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/gu, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const colName = (i: number) => { let s = ''; for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; };

// cell styles (cellXfs below): 0 plain, 1 header, 2 integer, 3 two decimals, 4 percent, 5 one decimal, 6 date, 7 wrapped text, 8 title
const STYLE: Record<Fmt, number> = { text: 0, int: 2, dec: 3, pct: 4, sec: 5, date: 6 };
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="3"><numFmt numFmtId="164" formatCode="yyyy-mm-dd hh:mm"/><numFmt numFmtId="165" formatCode="0.0%"/><numFmt numFmtId="166" formatCode="0.0"/></numFmts>
<fonts count="3"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="14"/><name val="Calibri"/><family val="2"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE8EBF0"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FF9AA1AC"/></bottom><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="9">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="1" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="2" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';

function widthsOf(s: Sheet): number[] {
  if (s.widths) return s.widths;
  return s.columns.map((c, i) => {
    let w = c.key.length + 3;
    if (c.fmt === 'date') w = Math.max(w, 17);
    for (const r of s.rows.slice(0, 300)) { const v = r[i]; if (typeof v === 'string') w = Math.max(w, Math.min(40, v.length + 2)); }
    return Math.min(w, 42);
  });
}

/** One worksheet's XML, in parts (a big sheet is never one string). Strings go to the shared table `sst`. */
function sheetXml(s: Sheet, sst: Map<string, number>, selected: boolean): BlobPart[] {
  const str = (v: string) => { let i = sst.get(v); if (i === undefined) sst.set(v, (i = sst.size)); return i; };
  const out: BlobPart[] = [];
  const last = colName(Math.max(0, s.columns.length - 1));
  const freeze = s.plain ? '' : s.freeze
    ? `<pane xSplit="${s.freeze}" ySplit="1" topLeftCell="${colName(s.freeze)}2" activePane="bottomRight" state="frozen"/><selection pane="topRight"/><selection pane="bottomLeft"/><selection pane="bottomRight"/>`
    : '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft"/>';
  out.push(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet ${NS}><sheetViews><sheetView workbookViewId="0"${selected ? ' tabSelected="1"' : ''}>${freeze}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>`);
  out.push(widthsOf(s).map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join(''));
  out.push('</cols><sheetData>');
  const head = s.plain ? 0 : 1;
  if (!s.plain) out.push(`<row r="1">${s.columns.map((c, i) => `<c r="${colName(i)}1" t="s" s="1"><v>${str(c.key)}</v></c>`).join('')}</row>`);
  const cols = s.columns.map((_, i) => colName(i));
  s.rows.forEach((r, ri) => {
    const n = ri + 1 + head;
    let x = `<row r="${n}">`;
    r.forEach((v, i) => {
      const ref = `${cols[i]}${n}`, fmt = s.columns[i]?.fmt ?? 'text';
      if (v === null || v === undefined || v === '') return;
      if (typeof v === 'object' && 'h' in v) { x += `<c r="${ref}" t="s" s="1"><v>${str(v.h)}</v></c>`; return; }
      if (typeof v === 'object') { x += `<c r="${ref}" s="${STYLE[fmt]}"><f>${esc(v.f)}</f></c>`; return; }
      if (typeof v === 'number') {
        if (!Number.isFinite(v)) return;
        const num = fmt === 'date' ? round(jstSerial(v), 9) : fmt === 'int' ? v : round(v, 6);
        x += `<c r="${ref}" s="${STYLE[fmt]}"><v>${num}</v></c>`;
        return;
      }
      const style = s.plain ? (ri === 0 ? 8 : fmt === 'text' && v.length > 60 ? 7 : 0) : STYLE[fmt];
      x += `<c r="${ref}" t="s"${style ? ` s="${style}"` : ''}><v>${str(v)}</v></c>`;
    });
    out.push(`${x}</row>`);
  });
  out.push('</sheetData>');
  if (s.filter && !s.plain) out.push(`<autoFilter ref="A1:${last}${Math.max(2, s.rows.length + 1)}"/>`);
  out.push('<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/></worksheet>');
  return out;
}

/** An .xlsx workbook of the sheets, the first one open. Formulas are left for the spreadsheet to calculate on open. */
export async function xlsx(sheets: Sheet[], meta: { title: string; app: string }): Promise<Blob> {
  const sst = new Map<string, number>();
  const parts = sheets.map((s, i) => new Blob(sheetXml(s, sst, i === 0)));
  const strings = new Blob([
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${sst.size}" uniqueCount="${sst.size}">`,
    ...[...sst.keys()].map((k) => `<si><t xml:space="preserve">${esc(k)}</t></si>`),
    '</sst>',
  ]);
  const quoteName = (n: string) => (/^[A-Za-z_][A-Za-z0-9_]*$/u.test(n) ? n : `'${n.replace(/'/g, "''")}'`);
  const filters = sheets.map((s, i) => (s.filter && !s.plain
    ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">${quoteName(s.name)}!$A$1:$${colName(Math.max(0, s.columns.length - 1))}$${Math.max(2, s.rows.length + 1)}</definedName>` : '')).join('');
  const now = new Date().toISOString().replace(/\.\d+Z$/u, 'Z');
  return zip([
    { name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>` },
    { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>' },
    { name: 'docProps/core.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(meta.title)}</dc:title><dc:creator>${esc(meta.app)}</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>` },
    { name: 'docProps/app.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>${esc(meta.app)}</Application></Properties>` },
    { name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook ${NS}><bookViews><workbookView activeTab="0"/></bookViews><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>${filters ? `<definedNames>${filters}</definedNames>` : ''}<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId${sheets.length + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>` },
    { name: 'xl/styles.xml', data: STYLES },
    { name: 'xl/sharedStrings.xml', data: strings },
    ...parts.map((p, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: p })),
  ]).then((b) => new Blob([b], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
}
