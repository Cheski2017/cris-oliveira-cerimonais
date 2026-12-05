import {HEADERS, OPTIONS, exportRows} from './model.mjs';

const encoder = new TextEncoder();
const xml = value => String(value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');
const column = n => String.fromCharCode(65 + n);
const cell = (value, ref, style = 0) => value === '' ? '' : typeof value === 'number' ? `<c r="${ref}" s="${style}"><v>${value}</v></c>` : `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is></c>`;
const row = (values, n, style = 0, height = 23) => `<row r="${n}" ht="${height}" customHeight="1">${values.map((v,i)=>cell(v,`${column(i)}${n}`,style)).join('')}</row>`;
const declaration = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';

// XLSX is a ZIP of XML parts. STORE entries keep this small exporter dependency-free.
function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) { crc ^= byte; for (let bit=0;bit<8;bit++) crc=(crc>>>1)^((crc&1)?0xedb88320:0); }
  return (crc ^ 0xffffffff) >>> 0;
}
function record(size, entries) {
  const a = new Uint8Array(size), v = new DataView(a.buffer);
  for (const [offset, value, width] of entries) width === 2 ? v.setUint16(offset,value,true) : v.setUint32(offset,value,true);
  return a;
}
function zip(files) {
  const chunks = [], directory = []; let offset = 0, directorySize = 0;
  for (const [path, text] of Object.entries(files)) {
    const name=encoder.encode(path), data=encoder.encode(text), crc=crc32(data);
    const local=record(30,[[0,0x04034b50,4],[4,20,2],[6,0x800,2],[12,33,2],[14,crc,4],[18,data.length,4],[22,data.length,4],[26,name.length,2]]);
    const central=record(46,[[0,0x02014b50,4],[4,20,2],[6,20,2],[8,0x800,2],[14,33,2],[16,crc,4],[20,data.length,4],[24,data.length,4],[28,name.length,2],[42,offset,4]]);
    chunks.push(local,name,data); directory.push(central,name); directorySize+=46+name.length; offset+=30+name.length+data.length;
  }
  const count=Object.keys(files).length;
  chunks.push(...directory,record(22,[[0,0x06054b50,4],[8,count,2],[10,count,2],[12,directorySize,4],[16,offset,4]]));
  const bytes=new Uint8Array(chunks.reduce((n,c)=>n+c.length,0)); let p=0;
  for(const chunk of chunks){bytes.set(chunk,p);p+=chunk.length;} return bytes;
}

export function makeXlsx(input) {
  const rows = exportRows(input), last = rows.length+2, limit=Math.max(last,1000);
  const widths=[30,8,27,24,36,30,11,19,19,22,12];
  const validations=[['G','Sexo'],['H','Tipo'],['I','Pagamento'],['J','Situação']].map(([col,name])=>`<dataValidation type="list" allowBlank="1" showErrorMessage="1" sqref="${col}3:${col}${limit}"><formula1>${name}</formula1></dataValidation>`).join('');
  const helpers=[['Sexo','Tipo','Situação','Grupo do convite','Pagamento'],...Array.from({length:6},(_,i)=>[OPTIONS.gender[i]||'',OPTIONS.age[i]||'',OPTIONS.status[i]||'',['Amigos','Amigos do noivo','Amigos da noiva','Família do noivo','Família da noiva','Padrinhos'][i]||'',OPTIONS.payment[i]||''])];
  const files={
    '[Content_Types].xml':`${declaration}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
    '_rels/.rels':`${declaration}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml':`${declaration}<workbook xmlns="${ns}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView activeTab="0"/></bookViews><sheets><sheet name="Planilha de convidados" sheetId="1" r:id="rId1"/><sheet name="Lista" sheetId="2" state="hidden" r:id="rId2"/></sheets><definedNames>${[['Sexo','A',4],['Tipo','B',6],['Situação','C',4],['Grupo','D',7],['Pagamento','E',4]].map(([n,c,end])=>`<definedName name="${n}">Lista!$${c}$2:$${c}$${end}</definedName>`).join('')}</definedNames></workbook>`,
    'xl/_rels/workbook.xml.rels':`${declaration}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml':`${declaration}<styleSheet xmlns="${ns}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF2EBCC3"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
    'xl/worksheets/sheet1.xml':`${declaration}<worksheet xmlns="${ns}"><dimension ref="A1:K${last}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="2" topLeftCell="A3" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.map((w,i)=>`<col min="${i+1}" max="${i+1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${row(['PLANILHA DE CONVIDADOS (2.0)'],1,2,40)}${row(HEADERS,2,1,54)}${rows.map((r,i)=>row(r,i+3,0,32)).join('')}</sheetData><mergeCells count="1"><mergeCell ref="A1:K1"/></mergeCells><dataValidations count="5">${validations}<dataValidation type="list" allowBlank="1" showErrorMessage="0" sqref="D3:D${limit}"><formula1>Grupo</formula1></dataValidation></dataValidations></worksheet>`,
    'xl/worksheets/sheet2.xml':`${declaration}<worksheet xmlns="${ns}"><sheetData>${helpers.map((r,i)=>row(r,i+1)).join('')}</sheetData></worksheet>`,
  };
  return zip(files);
}

export function downloadXlsx(data) {
  const bytes=makeXlsx(data), blob=new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
  const href=URL.createObjectURL(blob), a=document.createElement('a');
  a.href=href; a.download=`convidados-${data.title.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/gi,'-').replace(/^-|-$/g,'').toLowerCase()||'evento'}.xlsx`;
  a.click(); setTimeout(()=>URL.revokeObjectURL(href),1000);
}
