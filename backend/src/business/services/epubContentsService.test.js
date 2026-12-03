import assert from 'node:assert/strict';
import test from 'node:test';
import { strToU8, zipSync } from 'fflate';
import { parseEpubContents } from './epubContentsService.js';

const createEpub = (entries) => zipSync(Object.fromEntries(
  Object.entries(entries).map(([name, content]) => [name, strToU8(content)]),
));

const container = (packagePath = 'OPS/package.opf') => `
  <container xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
    <rootfiles><rootfile full-path="${packagePath}" media-type="application/oebps-package+xml"/></rootfiles>
  </container>`;

test('extracts nested EPUB 3 navigation entries', () => {
  const epub = createEpub({
    'META-INF/container.xml': container(),
    'OPS/package.opf': `
      <package xmlns="http://www.idpf.org/2007/opf">
        <manifest><item id="nav" href="nav.xhtml" properties="nav"/></manifest>
      </package>`,
    'OPS/nav.xhtml': `
      <html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
        <body><nav epub:type="toc"><ol>
          <li><a href="chapter1.xhtml">Capítulo 1</a><ol>
            <li><a href="chapter1.xhtml#part">Sección 1.1</a></li>
          </ol></li>
        </ol></nav></body>
      </html>`,
  });

  assert.deepEqual(parseEpubContents(epub), [
    { titulo: 'Capítulo 1', href: 'chapter1.xhtml', nivel: 0 },
    { titulo: 'Sección 1.1', href: 'chapter1.xhtml#part', nivel: 1 },
  ]);
});

test('extracts legacy NCX navigation entries', () => {
  const epub = createEpub({
    'META-INF/container.xml': container(),
    'OPS/package.opf': `
      <package xmlns="http://www.idpf.org/2007/opf">
        <manifest><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/></manifest>
      </package>`,
    'OPS/toc.ncx': `
      <ncx xmlns="http://www.daisy.org/z3986/2005/ncx/">
        <navMap><navPoint><navLabel><text>Introducción</text></navLabel><content src="intro.xhtml"/></navPoint></navMap>
      </ncx>`,
  });

  assert.deepEqual(parseEpubContents(epub), [
    { titulo: 'Introducción', href: 'intro.xhtml', nivel: 0 },
  ]);
});

test('rejects EPUB files without a package document', () => {
  const epub = createEpub({
    'META-INF/container.xml': container('OPS/missing.opf'),
  });

  assert.throws(() => parseEpubContents(epub), /No se encontró el paquete OPF/);
});
