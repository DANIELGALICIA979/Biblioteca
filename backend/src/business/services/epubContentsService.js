import { DOMParser } from '@xmldom/xmldom';
import { strFromU8, unzipSync } from 'fflate';
import path from 'node:path';

const localName = (node) => String(node?.localName || node?.nodeName || '').split(':').pop().toLowerCase();

const childElements = (node) => Array.from(node?.childNodes ?? [])
  .filter((child) => child.nodeType === 1);

const descendants = (node, name) => {
  const found = [];
  const visit = (parent) => {
    for (const child of childElements(parent)) {
      if (localName(child) === name) found.push(child);
      visit(child);
    }
  };
  visit(node);
  return found;
};

const parseXml = (source) => {
  const document = new DOMParser({
    onError: (level, message) => {
      if (level !== 'warning') throw new Error(message);
    },
  }).parseFromString(source, 'application/xml');

  if (!document.documentElement) throw new Error('El EPUB contiene XML inválido.');
  return document;
};

const resolveArchivePath = (basePath, relativePath) => {
  const resolved = path.posix.normalize(path.posix.join(basePath, relativePath));
  if (!resolved || resolved === '.' || resolved === '..' || resolved.startsWith('../')) return null;
  return resolved;
};

const elementText = (element) => String(element?.textContent ?? '').trim();

const extractNavContents = (navDocument) => {
  const nav = descendants(navDocument, 'nav')
    .find((element) => element.getAttributeNS('http://www.idpf.org/2007/ops', 'type') === 'toc'
      || element.getAttribute('epub:type') === 'toc')
    ?? descendants(navDocument, 'nav')[0];

  if (!nav) return [];
  const list = childElements(nav).find((element) => localName(element) === 'ol');
  if (!list) return [];

  const contents = [];
  const visitList = (orderedList, level) => {
    for (const item of childElements(orderedList).filter((element) => localName(element) === 'li')) {
      const itemChildren = childElements(item);
      const link = itemChildren.find((element) => ['a', 'span'].includes(localName(element)))
        ?? descendants(item, 'a')[0]
        ?? descendants(item, 'span')[0];
      const title = elementText(link);
      if (title) {
        contents.push({
          titulo: title,
          href: link?.getAttribute('href') || undefined,
          nivel: level,
        });
      }

      const nestedList = itemChildren.find((element) => localName(element) === 'ol');
      if (nestedList) visitList(nestedList, level + 1);
    }
  };
  visitList(list, 0);
  return contents;
};

const extractNcxContents = (ncxDocument) => {
  const navMap = descendants(ncxDocument, 'navmap')[0];
  if (!navMap) return [];

  const contents = [];
  const visitPoints = (parent, level) => {
    for (const point of childElements(parent).filter((element) => localName(element) === 'navpoint')) {
      const label = descendants(point, 'navlabel')[0];
      const title = label && descendants(label, 'text')[0];
      const content = childElements(point).find((element) => localName(element) === 'content');
      const titleText = elementText(title);
      if (titleText) {
        contents.push({
          titulo: titleText,
          href: content?.getAttribute('src') || undefined,
          nivel: level,
        });
      }
      visitPoints(point, level + 1);
    }
  };
  visitPoints(navMap, 0);
  return contents;
};

export const parseEpubContents = (epubData) => {
  const archive = unzipSync(new Uint8Array(epubData));
  const containerFile = archive['META-INF/container.xml'];
  if (!containerFile) throw new Error('El EPUB no contiene META-INF/container.xml.');

  const container = parseXml(strFromU8(containerFile));
  const rootfile = descendants(container, 'rootfile')[0]?.getAttribute('full-path');
  const packagePath = rootfile && resolveArchivePath('', rootfile);
  const packageFile = packagePath && archive[packagePath];
  if (!packageFile) throw new Error('No se encontró el paquete OPF del EPUB.');

  const packageDocument = parseXml(strFromU8(packageFile));
  const manifest = descendants(packageDocument, 'manifest')[0];
  const items = childElements(manifest).filter((element) => localName(element) === 'item');
  const opfDirectory = path.posix.dirname(packagePath);
  const navItem = items.find((item) => (item.getAttribute('properties') ?? '').split(/\s+/).includes('nav'));

  if (navItem) {
    const navPath = resolveArchivePath(opfDirectory, navItem.getAttribute('href'));
    const navFile = navPath && archive[navPath];
    if (!navFile) throw new Error('No se encontró el documento de navegación del EPUB.');
    return extractNavContents(parseXml(strFromU8(navFile)));
  }

  const ncxItem = items.find((item) => item.getAttribute('media-type') === 'application/x-dtbncx+xml');
  if (!ncxItem) return [];

  const ncxPath = resolveArchivePath(opfDirectory, ncxItem.getAttribute('href'));
  const ncxFile = ncxPath && archive[ncxPath];
  if (!ncxFile) throw new Error('No se encontró el índice NCX del EPUB.');
  return extractNcxContents(parseXml(strFromU8(ncxFile)));
};
