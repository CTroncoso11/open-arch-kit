import { describe, expect, it } from 'vitest';
import { readTable } from './import.js';

const datasetOf = (text: string, name?: string) => {
  const result = readTable(text, name);
  if (!('dataset' in result)) throw new Error(`Expected a dataset, got ${result.problem}`);
  return result.dataset;
};

const problemOf = (text: string) => {
  const result = readTable(text);
  if ('dataset' in result) throw new Error('Expected a problem');
  return result.problem;
};

describe('readTable JSON', () => {
  it('reads an array of objects, with a union of columns and null for missing', () => {
    const dataset = datasetOf(
      JSON.stringify([
        { id: 1, producto: 'Zapatillas', pagado: true },
        { id: 2, producto: null, pagado: false, nota: 'extra' },
      ]),
      'Pedidos',
    );
    expect(dataset).toEqual({
      title: 'Pedidos',
      columns: [
        { name: 'id', type: 'number' },
        { name: 'producto', type: 'text' },
        { name: 'pagado', type: 'bool' },
        { name: 'nota', type: 'text' },
      ],
      rows: [
        [1, 'Zapatillas', true, null],
        [2, null, false, 'extra'],
      ],
    });
  });

  it('reads an object with one array inside and handles hostile keys', () => {
    const text = '{"meta":1,"data":{"rows":[{"__proto__":"a","constructor":"1"},{"__proto__":"b","constructor":"2"}]}}';
    const dataset = datasetOf(text);
    expect(dataset.columns.map((column) => column.name)).toEqual(['__proto__', 'constructor']);
    expect(dataset.rows).toEqual([
      ['a', 1],
      ['b', 2],
    ]);
    expect(problemOf('{"a":1}')).toBe('json');
    expect(problemOf('{"a":[],"b":[]}')).toBe('json');
  });

  it('reads arrays of arrays with a header or generated names', () => {
    const header = datasetOf('[["id","producto","total"],[1,"Polera",12.5],[2,"Jeans",null]]');
    expect(header.columns).toEqual([
      { name: 'id', type: 'number' },
      { name: 'producto', type: 'text' },
      { name: 'total', type: 'number' },
    ]);
    expect(header.rows).toEqual([
      [1, 'Polera', 12.5],
      [2, 'Jeans', null],
    ]);
    const noHeader = datasetOf('[[1,"a"],[2,"b"]]');
    expect(noHeader.columns).toEqual([
      { name: 'column1', type: 'number' },
      { name: 'column2', type: 'text' },
    ]);
    expect(noHeader.rows).toEqual([
      [1, 'a'],
      [2, 'b'],
    ]);
    const duplicate = datasetOf('[["a","a",""],[1,2,3]]');
    expect(duplicate.columns.map((column) => column.name)).toEqual(['a', 'a_2', 'column3']);
    expect(problemOf('[["a","b"],[1,2,3]]')).toBe('json');
  });

  it('reports malformed JSON and empty tables', () => {
    expect(problemOf('[{"a":1},]')).toBe('json');
    expect(problemOf('[]')).toBe('noRows');
    expect(problemOf('[{}]')).toBe('noRows');
    expect(problemOf('[1,2]')).toBe('json');
    expect(problemOf('')).toBe('empty');
    expect(problemOf('   \n\t')).toBe('empty');
  });
});

describe('readTable CSV', () => {
  it('reads comma, semicolon and tab with BOM, CRLF, quotes and new lines inside quotes', () => {
    const text = '\uFEFFid;producto;nota\r\n007;"Polera, azul";"dice ""hola"""\r\n8;"Linea 1\nLinea 2";\r\n';
    const dataset = datasetOf(text);
    expect(dataset.columns).toEqual([
      { name: 'id', type: 'text' },
      { name: 'producto', type: 'text' },
      { name: 'nota', type: 'text' },
    ]);
    expect(dataset.rows).toEqual([
      ['007', 'Polera, azul', 'dice "hola"'],
      ['8', 'Linea 1\nLinea 2', null],
    ]);
    const tabs = datasetOf('id\tvalor\n1\t2,5\n2\t3');
    expect(tabs.columns).toEqual([
      { name: 'id', type: 'number' },
      { name: 'valor', type: 'text' },
    ]);
    expect(tabs.rows).toEqual([
      [1, '2,5'],
      [2, '3'],
    ]);
  });

  it('makes header names unique and handles single columns', () => {
    const dataset = datasetOf('a,a,,a\n1,2,3,4');
    expect(dataset.columns.map((column) => column.name)).toEqual(['a', 'a_2', 'column3', 'a_3']);
    expect(dataset.rows).toEqual([[1, 2, 3, 4]]);
    const single = datasetOf('nombre\nAna\nBeto\n');
    expect(single.columns).toEqual([{ name: 'nombre', type: 'text' }]);
    expect(single.rows).toEqual([['Ana'], ['Beto']]);
  });

  it('reports unclosed quotes, extra cells and tables without rows', () => {
    expect(problemOf('a,b\n"sin fin,1')).toBe('csv');
    const extra = readTable('a,b\n1,2\n1,2,3');
    expect(extra).toEqual(expect.objectContaining({ problem: 'csv' }));
    expect(problemOf('a,b')).toBe('noRows');
    expect(problemOf('a,b\n\n')).toBe('noRows');
  });
});

describe('readTable XML', () => {
  it('reads repeated elements with child elements and attributes', () => {
    const children = `<?xml version="1.0"?>
      <!-- comment -->
      <pedidos>
        <pedido><id>1</id><producto>Zapatillas</producto><total>45990</total><pagado>true</pagado></pedido>
        <pedido><id>2</id><producto>Polera</producto><total>12990</total><pagado>false</pagado></pedido>
      </pedidos>`;
    const dataset = datasetOf(children);
    expect(dataset.columns).toEqual([
      { name: 'id', type: 'number' },
      { name: 'producto', type: 'text' },
      { name: 'total', type: 'number' },
      { name: 'pagado', type: 'bool' },
    ]);
    expect(dataset.rows).toEqual([
      [1, 'Zapatillas', 45990, true],
      [2, 'Polera', 12990, false],
    ]);
    const attrs = datasetOf('<rows><row id="007" total="10"/><row id="8" total="20"/></rows>');
    expect(attrs.columns).toEqual([
      { name: 'id', type: 'text' },
      { name: 'total', type: 'number' },
    ]);
    expect(attrs.rows).toEqual([
      ['007', 10],
      ['8', 20],
    ]);
  });

  it('reads one record, wrappers and self-closing tags', () => {
    const single = datasetOf('<pedido><id>1</id><nombre>Ana</nombre></pedido>');
    expect(single.columns.map((column) => column.name)).toEqual(['id', 'nombre']);
    expect(single.rows).toEqual([[1, 'Ana']]);
    const wrapped = datasetOf('<data><items><item><id>1</id></item><item><id>2</id></item></items></data>');
    expect(wrapped.rows).toEqual([[1], [2]]);
    const onlyOne = datasetOf('<rows><row><id>1</id></row></rows>');
    expect(onlyOne.columns).toEqual([{ name: 'id', type: 'number' }]);
    expect(onlyOne.rows).toEqual([[1]]);
    const selfClosing = datasetOf('<rows><row id="1"/><row id="2"/></rows>');
    expect(selfClosing.rows).toEqual([[1], [2]]);
  });

  it('decodes only the five basic entities and numeric entities', () => {
    const text = `<rows><row><v>&lt;script&gt; &amp; &quot;x&quot; &apos;y&apos; &#65;&#x42; &custom; &xxe;</v></row></rows>`;
    const dataset = datasetOf(text);
    expect(dataset.rows).toEqual([['<script> & "x" \'y\' AB &custom; &xxe;']]);
  });

  it('never expands custom or external entities in DOCTYPE', () => {
    const text = `<?xml version="1.0"?>
      <!DOCTYPE rows [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>
      <rows><row><v>&xxe;</v></row></rows>`;
    const dataset = datasetOf(text);
    expect(dataset.rows).toEqual([['&xxe;']]);
  });

  it('handles comments, CDATA and reports malformed XML', () => {
    const text = '<rows><!-- x --><row><v><![CDATA[<b>&amp;</b>]]></v></row></rows>';
    expect(datasetOf(text).rows).toEqual([['<b>&amp;</b>']]);
    expect(problemOf('<rows><row></rows>')).toBe('xml');
    expect(problemOf('<rows><row><v>1</v></row>')).toBe('xml');
    expect(problemOf('<rows><row></row></rows><other/>')).toBe('xml');
    expect(problemOf('<?xml version="1.0"?>')).toBe('xml');
    expect(problemOf('<rows/>')).toBe('noRows');
  });
});

describe('readTable limits', () => {
  it('reports too many rows or columns for every format', () => {
    const rows = Array.from({ length: 501 }, (_, index) => `r${index},${index}`).join('\n');
    expect(problemOf(`id,v\n${rows}`)).toBe('tooMany');
    const columns = Array.from({ length: 31 }, (_, index) => `c${index}`).join(',');
    expect(problemOf(`${columns}\n${Array.from({ length: 31 }, () => '1').join(',')}`)).toBe('tooMany');
    expect(problemOf(JSON.stringify(Array.from({ length: 501 }, (_, id) => ({ id }))))).toBe('tooMany');
    const xmlRows = Array.from({ length: 501 }, (_, id) => `<row><id>${id}</id></row>`).join('');
    expect(problemOf(`<rows>${xmlRows}</rows>`)).toBe('tooMany');
  });
});

describe('readTable hard cases', () => {
  it('keeps every digit of a long id', () => {
    expect(datasetOf('[{"id":12345678901234567890}]').rows).toEqual([['12345678901234567890']]);
    expect(datasetOf('id\n12345678901234567890').rows).toEqual([['12345678901234567890']]);
    expect(datasetOf('<r><p id="12345678901234567890"/></r>').rows).toEqual([['12345678901234567890']]);
    expect(datasetOf('[{"a":1e3,"b":-0,"c":0.30000000000000004}]').rows).toEqual([[1000, 0, 0.30000000000000004]]);
  });

  it('writes nested values as JSON without hiding private names', () => {
    expect(datasetOf('[{"a":{"token":"t","n":[1,null,true]}}]').rows).toEqual([['{"token":"t","n":[1,null,true]}']]);
    expect(datasetOf('<r><p><tag>a</tag><tag>b</tag><id>1</id></p></r>').rows).toEqual([['["a","b"]', 1]]);
  });

  it('reads accents, a quoted header over two lines and empty extra cells', () => {
    const dataset = datasetOf('"año,\nfiscal";región\n2026;Ñuñoa;;\n');
    expect(dataset.columns.map((column) => column.name)).toEqual(['año,\nfiscal', 'región']);
    expect(dataset.rows).toEqual([[2026, 'Ñuñoa']]);
  });

  it('says the line of the problem', () => {
    expect(readTable('a,b\n\n1,2,3')).toEqual({ problem: 'csv', detail: 'line 3: 3 > 2' });
    expect(readTable('[\n1,]')).toEqual({ problem: 'json', detail: 'line 2' });
    expect(readTable('<a>\n<b></c></a>')).toEqual({ problem: 'xml', detail: 'line 2' });
  });

  it('keeps attribute and child of one name, and the text beside attributes', () => {
    const dataset = datasetOf('<r><p id="1"><id>2</id></p><p id="3">x</p><p/></r>');
    expect(dataset.columns.map((column) => column.name)).toEqual(['id', 'id_2', 'value']);
    expect(dataset.rows).toEqual([
      [1, 2, null],
      [3, null, 'x'],
      [null, null, null],
    ]);
  });
});
