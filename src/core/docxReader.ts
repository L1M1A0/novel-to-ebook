import { readFile } from 'node:fs/promises'
import JSZip from 'jszip'
import { cleanXmlText, escapeXml, unescapeXml } from './encoding'

const PARA = /<w:p(?:\s[^>]*)?>.*?<\/w:p>/gs
const PSTYLE = /<w:pStyle w:val="([^"]+)"/
const TOKEN = /(<w:t(?:\s[^>]*)?>)(.*?)<\/w:t>|<w:br(?:\s[^>]*)?\/>|<w:tab(?:\s[^>]*)?\/>/gs
const STYLE_DEF = /<w:style [^>]*w:styleId="([^"]+)"[^>]*>(.*?)<\/w:style>/gs
const STYLE_NAME = /<w:name w:val="([^"]+)"/
const HEADING_LEVEL = /heading\s+(\d+)/i

export interface DocxItem {
  text: string
  level: number
}

function paraText(para: string): string {
  let out = ''
  for (const match of para.matchAll(TOKEN)) {
    if (match[1] !== undefined) {
      out += unescapeXml(match[2])
    } else if (match[0].includes('<w:br')) {
      out += '\n'
    } else {
      out += '\t'
    }
  }
  return cleanXmlText(out)
}

export async function readDocxItems(path: string): Promise<DocxItem[]> {
  const buffer = await readFile(path)
  const zip = await JSZip.loadAsync(buffer)
  const doc = (await zip.file('word/document.xml')!.async('string')) || ''
  const styles = (await zip.file('word/styles.xml')!.async('string')) || ''

  const nameMap = new Map<string, string>()
  for (const match of styles.matchAll(STYLE_DEF)) {
    const name = STYLE_NAME.exec(match[2])
    nameMap.set(match[1], name ? name[1] : match[1])
  }

  const items: DocxItem[] = []
  for (const para of doc.match(PARA) || []) {
    const sm = PSTYLE.exec(para)
    const style = sm ? (nameMap.get(sm[1]) || 'Normal') : 'Normal'
    if (style.toLowerCase().startsWith('toc')) continue
    const text = paraText(para).trim()
    if (!text) continue
    if (text === '目录' && items.length === 0) continue
    const levelMatch = HEADING_LEVEL.exec(style)
    items.push({ text, level: levelMatch ? Number(levelMatch[1]) : 0 })
  }
  return items
}

/** Extract every visible w:t text node from a DOCX (used for verbatim checks). */
export async function readDocxRawText(path: string): Promise<string> {
  const buffer = await readFile(path)
  const zip = await JSZip.loadAsync(buffer)
  const doc = (await zip.file('word/document.xml')!.async('string')) || ''
  const parts: string[] = []
  for (const match of doc.matchAll(/<w:t(?:\s[^>]*)?>(.*?)<\/w:t>/gs)) {
    parts.push(unescapeXml(match[1]))
  }
  return cleanXmlText(parts.join(''))
}

/** Re-escape a plain string for XML output (kept here for symmetry with the reader). */
export function toXmlText(value: string): string {
  return escapeXml(value)
}
