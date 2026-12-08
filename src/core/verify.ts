import { readFile } from 'node:fs/promises'
import JSZip from 'jszip'
import { XMLValidator } from 'fast-xml-parser'
import { normalizeWhitespace, unescapeXml, cleanXmlText } from './encoding'
import { decodeTextFile } from './encoding'
import { readDocxItems, readDocxRawText } from './docxReader'
import type { VerificationReport } from './types'

function assertXml(xml: string, label: string): void {
  const result = XMLValidator.validate(xml)
  if (result !== true) {
    throw new Error(`${label} XML 不合法：${JSON.stringify(result.err)}`)
  }
}

export async function verifyGeneratedDocx(docxPath: string): Promise<VerificationReport> {
  const buffer = await readFile(docxPath)
  const zip = await JSZip.loadAsync(buffer)
  const doc = (await zip.file('word/document.xml')!.async('string')) || ''
  const styles = (await zip.file('word/styles.xml')!.async('string')) || ''
  assertXml(doc, 'document.xml')
  assertXml(styles, 'styles.xml')

  const details: string[] = []
  const tocFields = (doc.match(/ TOC \\o /g) || []).length
  const pageRefs = (doc.match(/ PAGEREF /g) || []).length
  const internalLinks = (doc.match(/ HYPERLINK \\l /g) || []).length
  const indent = (doc.match(/w:firstLineChars="200"/g) || []).length
  const headings = (styles.match(/w:val="heading \d"/g) || []).length
  details.push(`TOC 域 ${tocFields}，目录项 ${pageRefs}，内部跳转 ${internalLinks}`)
  details.push(`首行缩进 ${indent} 段，标题样式 ${headings} 种`)

  const structureOk = tocFields > 0 && pageRefs > 0 && internalLinks === pageRefs && indent > 0 && headings >= 2
  if (!structureOk) details.push('DOCX 结构检查未通过')

  return {
    chars: 0,
    toc: pageRefs,
    chapters: 0,
    blocks: 0,
    sourcePreserved: false,
    structureOk,
    linksOk: internalLinks === pageRefs,
    textMatch: true,
    details
  }
}

export async function verifySourcePreserved(
  txtPath: string,
  docxPath: string
): Promise<VerificationReport> {
  const { text } = await decodeTextFile(txtPath)
  const docxText = await readDocxRawText(docxPath)
  const source = normalizeWhitespace(text)
  const target = normalizeWhitespace(docxText)
  const index = target.indexOf(source)
  const preserved = index >= 0
  return {
    chars: source.length,
    toc: 0,
    chapters: 0,
    blocks: 0,
    sourcePreserved: preserved,
    structureOk: true,
    linksOk: true,
    textMatch: preserved,
    details: [
      `原文去空白 ${source.length} 字符，DOCX 去空白 ${target.length} 字符`,
      preserved ? `原文作为连续完整子串出现在位置 ${index}` : '原文未完整出现在 DOCX 中'
    ]
  }
}

export async function verifyEpubAgainstDocx(
  epubPath: string,
  docxPath: string
): Promise<VerificationReport> {
  const buffer = await readFile(epubPath)
  const zip = await JSZip.loadAsync(buffer)
  const names = Object.keys(zip.files)
  const details: string[] = []

  if (names[0] !== 'mimetype') throw new Error('mimetype 不是首个条目')
  const mimetype = await zip.file('mimetype')!.async('string')
  if (mimetype !== 'application/epub+zip') throw new Error('mimetype 内容错误')

  for (const name of [
    'META-INF/container.xml',
    'OEBPS/content.opf',
    'OEBPS/nav.xhtml',
    'OEBPS/toc.ncx'
  ]) {
    if (!zip.file(name)) throw new Error(`缺少 ${name}`)
    assertXml(await zip.file(name)!.async('string'), name)
  }
  if (!zip.file('OEBPS/style.css')) throw new Error('缺少样式表')

  const chapterNames = names
    .filter((name) => /^OEBPS\/text\/c\d+\.xhtml$/.test(name))
    .sort()

  let epubText = ''
  let blocks = 0
  const TAG = /<[^>]+>/g
  for (const name of chapterNames) {
    const xml = await zip.file(name)!.async('string')
    assertXml(xml, name)
    const matches = xml.matchAll(/<(?:h1|h2|p)[^>]*>(.*?)<\/(?:h1|h2|p)>/gs)
    for (const match of matches) {
      epubText += unescapeXml(match[1].replace(TAG, ''))
      blocks += 1
    }
  }

  const nav = await zip.file('OEBPS/nav.xhtml')!.async('string')
  const links = Array.from(nav.matchAll(/<a href="([^"]+)">/g), (m) => m[1])
  const ncx = await zip.file('OEBPS/toc.ncx')!.async('string')
  const srcs = Array.from(ncx.matchAll(/<content src="([^"]+)"\/>/g), (m) => m[1])
  const linksOk = links.every((href) => names.includes(`OEBPS/${href}`)) &&
    srcs.every((href) => names.includes(`OEBPS/${href}`)) &&
    links.length === srcs.length
  if (!linksOk) throw new Error('EPUB 目录存在悬空链接或 nav/ncx 条目数不一致')

  const items = await readDocxItems(docxPath)
  const a = normalizeWhitespace(cleanXmlText(items.map((item) => item.text).join('')))
  const b = normalizeWhitespace(epubText)
  const textMatch = a === b
  if (!textMatch) {
    let first = 0
    while (first < Math.min(a.length, b.length) && a[first] === b[first]) first += 1
    throw new Error(`文本不一致：DOCX ${a.length} 字符，EPUB ${b.length} 字符，首个差异位置 ${first}`)
  }

  details.push(`目录 ${links.length} 项，章节 ${chapterNames.length} 个，文本块 ${blocks} 个`)
  details.push(`去空白逐字一致，共 ${a.length} 字符`)

  return {
    chars: a.length,
    toc: links.length,
    chapters: chapterNames.length,
    blocks,
    sourcePreserved: true,
    structureOk: true,
    linksOk,
    textMatch,
    details
  }
}
