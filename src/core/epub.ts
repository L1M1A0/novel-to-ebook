import { createHash } from 'node:crypto'
import { writeFile, mkdir } from 'node:fs/promises'
import { dirname, basename, extname, join } from 'node:path'
import JSZip from 'jszip'
import { escapeXml } from './encoding'
import { readDocxItems, type DocxItem } from './docxReader'

export interface Chapter {
  idx: number
  title: string
  level: number
  lines: string[]
}

export interface TocEntry {
  idx: number
  title: string
  level: number
  file: string
}

const CSS = `@charset "UTF-8";
body { font-family: "Songti SC", "SimSun", serif; line-height: 1.75; margin: 1em; }
h1 { text-align: center; font-size: 1.4em; margin: 2em 0 1em; }
h2 { text-align: center; font-size: 1.2em; margin: 1.8em 0 0.8em; }
p { text-indent: 2em; text-align: justify; margin: 0 0 0.5em; }
ol { line-height: 1.6; }
a { color: inherit; text-decoration: none; }
`

function uuidV5(name: string): string {
  const ns = Buffer.from('6ba7b8119dad11d180b400c04fd430c8', 'hex')
  const hash = createHash('sha1').update(Buffer.concat([ns, Buffer.from(name, 'utf8')])).digest()
  const bytes = Array.from(hash.subarray(0, 16))
  bytes[6] = (bytes[6] & 0x0f) | 0x50
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = bytes.map((b) => b.toString(16).padStart(2, '0')).join('')
  return `urn:uuid:${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

export function buildChapters(items: DocxItem[]): { chapters: Chapter[]; toc: TocEntry[] } {
  const chapters: Chapter[] = []
  const toc: TocEntry[] = []
  for (const item of items) {
    if (item.level) {
      const idx = chapters.length + 1
      chapters.push({ idx, title: item.text, level: item.level, lines: [] })
      toc.push({ idx, title: item.text, level: item.level, file: `text/c${String(idx).padStart(4, '0')}.xhtml` })
    } else {
      if (chapters.length === 0) {
        chapters.push({ idx: 1, title: '正文', level: 0, lines: [] })
      }
      chapters[chapters.length - 1].lines.push(item.text)
    }
  }
  return { chapters, toc }
}

function xhtmlChapter(chapter: Chapter): string {
  const lines = chapter.lines.map((line) =>
    `<p>${line.split('\n').map((p) => escapeXml(p)).join('<br/>')}</p>`
  )
  let heading = ''
  if (chapter.level) {
    const tag = chapter.level <= 1 ? 'h1' : 'h2'
    heading = `<${tag} id="sec-${String(chapter.idx).padStart(4, '0')}">${escapeXml(chapter.title)}</${tag}>`
  }
  return `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="zh-CN">
<head><title>${escapeXml(chapter.title)}</title><link rel="stylesheet" type="text/css" href="../style.css"/></head>
<body>
${heading}
${lines.join('\n')}
</body>
</html>
`
}

function navXhtml(toc: TocEntry[]): string {
  interface NavNode extends TocEntry { children: NavNode[] }
  const root: NavNode[] = []
  const stack: Array<{ level: number; children: NavNode[] }> = [{ level: -1, children: root }]
  for (const entry of toc) {
    const level = Math.max(entry.level, 1)
    while (stack.length > 1 && stack[stack.length - 1].level >= level) stack.pop()
    const node: NavNode = { ...entry, children: [] }
    stack[stack.length - 1].children.push(node)
    stack.push({ level, children: node.children })
  }
  const render = (nodes: NavNode[]): string => {
    const out = ['<ol>']
    for (const node of nodes) {
      out.push(`<li><a href="${node.file}">${escapeXml(node.title)}</a>`)
      if (node.children.length) out.push(render(node.children))
      out.push('</li>')
    }
    out.push('</ol>')
    return out.join('\n')
  }
  return `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="zh-CN">
<head><title>目录</title><link rel="stylesheet" type="text/css" href="style.css"/></head>
<body><nav epub:type="toc" id="toc"><h1>目录</h1>
${render(root)}
</nav></body>
</html>
`
}

function ncx(toc: TocEntry[], title: string, uid: string): string {
  const nodes = toc.map((entry, i) =>
    `<navPoint id="np${i + 1}" playOrder="${i + 1}"><navLabel><text>${escapeXml(entry.title)}</text></navLabel><content src="${entry.file}"/></navPoint>`
  )
  return `<?xml version="1.0" encoding="utf-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1" xml:lang="zh-CN">
<head><meta name="dtb:uid" content="${escapeXml(uid)}"/><meta name="dtb:depth" content="2"/><meta name="dtb:totalPageCount" content="0"/><meta name="dtb:maxPageNumber" content="0"/></head>
<docTitle><text>${escapeXml(title)}</text></docTitle>
<navMap>
${nodes.join('\n')}
</navMap>
</ncx>
`
}

function opf(title: string, chapters: Chapter[], uid: string, modified: string): string {
  const manifest = [
    '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
    '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>',
    '<item id="css" href="style.css" media-type="text/css"/>'
  ]
  const spine: string[] = []
  for (const chapter of chapters) {
    const id = `c${String(chapter.idx).padStart(4, '0')}`
    manifest.push(`<item id="${id}" href="text/${id}.xhtml" media-type="application/xhtml+xml"/>`)
    spine.push(`<itemref idref="${id}"/>`)
  }
  return `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="zh-CN">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="bookid">${escapeXml(uid)}</dc:identifier>
<dc:title>${escapeXml(title)}</dc:title><dc:language>zh-CN</dc:language>
<dc:creator>NovelToEbook</dc:creator>
<meta property="dcterms:modified">${modified}</meta>
</metadata>
<manifest>
${manifest.join('\n')}
</manifest>
<spine toc="ncx">
${spine.join('\n')}
</spine>
</package>
`
}

export interface EpubBuildResult {
  path: string
  title: string
  toc: number
  chapters: number
  paragraphs: number
  size: number
}

export async function convertDocxToEpub(docxPath: string, outPath: string): Promise<EpubBuildResult> {
  const items = await readDocxItems(docxPath)
  const { chapters, toc } = buildChapters(items)
  const title = basename(docxPath, extname(docxPath)).replace('（目录版）', '')
  const uid = uuidV5(docxPath)
  const modified = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')

  await mkdir(dirname(outPath), { recursive: true })
  const zip = new JSZip()
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
  zip.file('META-INF/container.xml', `<?xml version="1.0" encoding="utf-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>
`)
  zip.file('OEBPS/content.opf', opf(title, chapters, uid, modified))
  zip.file('OEBPS/nav.xhtml', navXhtml(toc))
  zip.file('OEBPS/toc.ncx', ncx(toc, title, uid))
  zip.file('OEBPS/style.css', CSS)
  for (const chapter of chapters) {
    zip.file(`OEBPS/text/c${String(chapter.idx).padStart(4, '0')}.xhtml`, xhtmlChapter(chapter))
  }
  const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
  await writeFile(outPath, buffer)
  return {
    path: outPath,
    title,
    toc: toc.length,
    chapters: chapters.length,
    paragraphs: chapters.reduce((sum, chapter) => sum + chapter.lines.length, 0),
    size: buffer.length
  }
}

export function epubOutputPath(docxPath: string, outputDir: string): string {
  const name = basename(docxPath, extname(docxPath)).replace('（目录版）', '')
  return join(outputDir, `${name}.epub`)
}
