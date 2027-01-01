/**
 * A table as an Excel file (.xlsx) or as CSV, without a library: an .xlsx is a zip of a
 * few small XML files, and a zip may hold them uncompressed.
 */

export interface Column {
  title: string;
  /** In characters, as Excel counts it. */
  width: number;
}
/** A number, a moment (Date), text, or text that opens a link; null is an empty cell. */
export type Cell = number | Date | string | { text: string; url: string } | null;

const encoder = new TextEncoder();
// Characters XML does not allow are dropped: a token's name can hold anything.
const escapeXml = (value: string) =>
  value
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const columnName = (index: number): string =>
  (index >= 26 ? columnName(Math.floor(index / 26) - 1) : '') + String.fromCharCode(65 + (index % 26));
/** Days since 1899-12-30 in the computer's own time zone: how Excel keeps a moment. */
const serialDate = (date: Date) => (date.getTime() - date.getTimezoneOffset() * 60_000) / 86_400_000 + 25_569;

const HEADER = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const RELS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006';
/** Indexes into `cellXfs` below. */
const STYLE = { date: 1, head: 2, link: 3, number: 4 };

const STYLES = `${HEADER}<styleSheet xmlns="${MAIN}"><numFmts count="2"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd\\ hh:mm:ss"/><numFmt numFmtId="165" formatCode="#,##0.##################"/></numFmts><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><u/><sz val="11"/><color rgb="FF0563C1"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE8EEF7"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

/** The Excel file's bytes. */
export function toXlsx(sheet: string, columns: Column[], rows: Cell[][]): Uint8Array {
  const links: { at: string; url: string }[] = [];
  const textCell = (at: string, value: string, style?: number) =>
    `<c r="${at}"${style ? ` s="${style}"` : ''} t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
  const cell = (value: Cell, at: string): string => {
    if (value === null || value === '') return '';
    if (typeof value === 'number') return Number.isFinite(value) ? `<c r="${at}" s="${STYLE.number}"><v>${value}</v></c>` : '';
    if (value instanceof Date) return `<c r="${at}" s="${STYLE.date}"><v>${serialDate(value)}</v></c>`;
    if (typeof value === 'string') return textCell(at, value);
    links.push({ at, url: value.url });
    return textCell(at, value.text, STYLE.link);
  };
  const body = rows.map((row, r) => `<row r="${r + 2}">${row.map((value, c) => cell(value, `${columnName(c)}${r + 2}`)).join('')}</row>`).join('');
  const range = `A1:${columnName(columns.length - 1)}${rows.length + 1}`;
  const sheetXml =
    `${HEADER}<worksheet xmlns="${MAIN}" xmlns:r="${RELS}"><dimension ref="${range}"/>` +
    '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
    `<cols>${columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width}" customWidth="1"/>`).join('')}</cols>` +
    `<sheetData><row r="1">${columns.map((c, i) => textCell(`${columnName(i)}1`, c.title, STYLE.head)).join('')}</row>${body}</sheetData>` +
    `<autoFilter ref="${range}"/>` +
    (links.length ? `<hyperlinks>${links.map((l, i) => `<hyperlink ref="${l.at}" r:id="rId${i + 1}"/>`).join('')}</hyperlinks>` : '') +
    '</worksheet>';
  const relation = (id: number, type: string, target: string, outside = false) =>
    `<Relationship Id="rId${id}" Type="${RELS}/${type}" Target="${escapeXml(target)}"${outside ? ' TargetMode="External"' : ''}/>`;
  const relations = (list: string[]) => `${HEADER}<Relationships xmlns="${PACKAGE}/relationships">${list.join('')}</Relationships>`;
  const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  return zip([
    [
      '[Content_Types].xml',
      `${HEADER}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${type}.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${type}.styles+xml"/></Types>`,
    ],
    ['_rels/.rels', relations([relation(1, 'officeDocument', 'xl/workbook.xml')])],
    [
      'xl/workbook.xml',
      `${HEADER}<workbook xmlns="${MAIN}" xmlns:r="${RELS}"><sheets><sheet name="${escapeXml(sheet.slice(0, 31))}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    ],
    ['xl/_rels/workbook.xml.rels', relations([relation(1, 'worksheet', 'worksheets/sheet1.xml'), relation(2, 'styles', 'styles.xml')])],
    ['xl/styles.xml', STYLES],
    ['xl/worksheets/sheet1.xml', sheetXml],
    ...(links.length
      ? [['xl/worksheets/_rels/sheet1.xml.rels', relations(links.map((l, i) => relation(i + 1, 'hyperlink', l.url, true)))] as [string, string]]
      : []),
  ]);
}

/**
 * CSV as Excel opens it by a double click: UTF-8 with its mark and, in Russian, `;`
 * between the cells and a decimal comma. Of a link only its text is left.
 */
export function toCsv(columns: Column[], rows: Cell[][], lang: 'en' | 'ru'): Uint8Array {
  const separator = lang === 'ru' ? ';' : ',';
  const two = (n: number) => String(n).padStart(2, '0');
  const plain = (value: Cell): string => {
    if (value === null) return '';
    if (typeof value === 'number') return lang === 'ru' ? decimalText(value).replace('.', ',') : decimalText(value);
    if (value instanceof Date) {
      return `${value.getFullYear()}-${two(value.getMonth() + 1)}-${two(value.getDate())} ${two(value.getHours())}:${two(value.getMinutes())}:${two(value.getSeconds())}`;
    }
    const text = typeof value === 'string' ? value : value.text;
    // Excel would run a token named "=…" as a formula.
    return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  };
  const quoted = (text: string) => (/["\r\n]/.test(text) || text.includes(separator) ? `"${text.replace(/"/g, '""')}"` : text);
  const lines = [columns.map((c) => c.title), ...rows.map((row) => row.map(plain))];
  return encoder.encode(`\ufeff${lines.map((line) => line.map(quoted).join(separator)).join('\r\n')}\r\n`);
}

/** Without an exponent: 0.0000001, not 1e-7. */
const decimalText = (value: number) => (/e/.test(String(value)) ? value.toFixed(18).replace(/\.?0+$/, '') : String(value));

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) crc = CRC[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** A zip of uncompressed files. */
function zip(files: [string, string][]): Uint8Array {
  const parts: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let offset = 0;
  const fields = (...list: [size: 2 | 4, value: number][]) => {
    const out = new DataView(new ArrayBuffer(list.reduce((sum, [size]) => sum + size, 0)));
    let at = 0;
    for (const [size, value] of list) {
      if (size === 2) out.setUint16(at, value, true);
      else out.setUint32(at, value, true);
      at += size;
    }
    return new Uint8Array(out.buffer);
  };
  // 1 January 1980, the first day a zip knows: the same history always makes the same file.
  const DATE = 0x21;
  for (const [name, content] of files) {
    const title = encoder.encode(name);
    const data = encoder.encode(content);
    const common: [2 | 4, number][] = [[2, 20], [2, 0x0800], [2, 0], [2, 0], [2, DATE], [4, crc32(data)], [4, data.length], [4, data.length], [2, title.length], [2, 0]];
    const local = fields([4, 0x04034b50], ...common);
    parts.push(local, title, data);
    directory.push(fields([4, 0x02014b50], [2, 20], ...common, [2, 0], [2, 0], [2, 0], [4, 0], [4, offset]), title);
    offset += local.length + title.length + data.length;
  }
  const size = directory.reduce((sum, part) => sum + part.length, 0);
  const all = [...parts, ...directory, fields([4, 0x06054b50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, size], [4, offset], [2, 0])];
  const out = new Uint8Array(offset + size + 22);
  let at = 0;
  for (const part of all) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
