import { describe, expect, it } from 'vitest';
import { buildPdf, markdownToPdfBlocks } from '../src/lib/pdf';

async function readPdf(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let content = '';
  for (const byte of bytes) content += String.fromCharCode(byte);
  return content;
}

function expectValidXref(pdf: string): void {
  const xrefOffset = Number(pdf.match(/startxref\n(\d+)\n%%EOF/)?.[1]);
  expect(Number.isInteger(xrefOffset)).toBe(true);
  expect(pdf.slice(xrefOffset, xrefOffset + 5)).toBe('xref\n');

  const xref = pdf.slice(xrefOffset).match(/^xref\n0 (\d+)\n([\s\S]*?)trailer\n/);
  expect(xref).not.toBeNull();
  if (!xref) return;

  const objectCount = Number(xref[1]);
  const entries = xref[2]!.trimEnd().split('\n');
  expect(entries).toHaveLength(objectCount);
  for (let objectNumber = 1; objectNumber < objectCount; objectNumber += 1) {
    const entry = entries[objectNumber]!.trim();
    const offset = Number(entry.slice(0, 10));
    expect(entry).toMatch(/^\d{10} 00000 n$/);
    expect(pdf.slice(offset, offset + `${objectNumber} 0 obj\n`.length)).toBe(`${objectNumber} 0 obj\n`);
  }
}

describe('article PDF generation', () => {
  it('converts the supported article Markdown blocks and omits figures', () => {
    const markdown = [
      '# Article title',
      'A **bold** and *italic* paragraph with `code`.',
      '![Figure caption](figure.svg)',
      '| Sport | Input |\n| --- | --- |\n| Tennis | Swing |',
      '- First item\n- Second item',
      '1. Numbered item',
      '[12] A reference',
    ].join('\n\n');
    const blocks = markdownToPdfBlocks(markdown);

    expect(blocks).toEqual([
      { text: 'Article title', size: 20, font: 'bold', gapBefore: 4 },
      { text: 'A bold and italic paragraph with code.', size: 11, font: 'regular', gapBefore: 6 },
      { text: 'Sport   |   Input', size: 9.5, font: 'bold', gapBefore: 8, indent: 8 },
      { text: 'Tennis   |   Swing', size: 9.5, font: 'regular', gapBefore: 0, indent: 8 },
      { text: '•  First item', size: 11, font: 'regular', gapBefore: 6, indent: 10 },
      { text: '•  Second item', size: 11, font: 'regular', gapBefore: 0, indent: 10 },
      { text: '1. Numbered item', size: 11, font: 'regular', gapBefore: 6, indent: 10 },
      { text: '[12] A reference', size: 9, font: 'regular', gapBefore: 6 },
    ]);
  });

  it('transliterates unsupported Polish c-acute names instead of replacing them', async () => {
    const pdf = await readPdf(
      buildPdf('Ivasić-Kos and Baraković', [{ text: 'Ivasić-Kos; Baraković', size: 11, font: 'regular' }]),
    );

    expect(pdf).toContain('/Title (Ivasic-Kos and Barakovic)');
    expect(pdf).toContain('(Ivasic-Kos; Barakovic) Tj');
    expect(pdf).not.toContain('Ivasi?-Kos');
    expect(pdf).not.toContain('Barakovi?');
  });

  it('maps supported notation and WinAnsi characters while replacing unsupported glyphs', async () => {
    const pdf = await readPdf(buildPdf('Symbols − ≥ ᵢ ᵣ 𝓰 ₒ ₚ ć Ć € … é 🏃', []));

    expect(pdf).toContain(
      `/Title (Symbols - >= _i _r _g _o _p c C ${String.fromCharCode(0x80)} ${String.fromCharCode(0x85)} é ?)`,
    );
  });

  it('escapes PDF string delimiters and emits valid offsets across pages', async () => {
    const pdf = await readPdf(
      buildPdf('A (title) \\ path', [
        { text: 'Parentheses (and) a backslash \\', size: 11, font: 'regular' },
        { text: `${'word '.repeat(800)}${'x'.repeat(200)}`, size: 11, font: 'regular' },
      ]),
    );

    expect(pdf.startsWith('%PDF-1.4\n')).toBe(true);
    expect(pdf).toContain('/Title (A \\(title\\) \\\\ path)');
    expect(pdf).toContain('(Parentheses \\(and\\) a backslash \\\\) Tj');
    expect(pdf).toMatch(/\/Count [2-9]\d*/);
    expect(pdf).toContain('(1 / ');
    expect(pdf).toContain('(2 / ');
    expect(pdf.endsWith('%%EOF\n')).toBe(true);
    expectValidXref(pdf);
  });
});
