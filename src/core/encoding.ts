import { readFile } from 'node:fs/promises'

export interface DecodedText {
  text: string
  encoding: string
  bytes: number
}

/** Decode a novel TXT with the same encoding preference as the original skill. */
export async function decodeTextFile(path: string): Promise<DecodedText> {
  const raw = await readFile(path)
  const candidates = ['utf-8-sig', 'utf-8', 'gb18030', 'gbk']
  for (const enc of candidates) {
    try {
      const label = enc === 'utf-8-sig' ? 'utf-8' : enc
      const decoder = new TextDecoder(label, { fatal: true })
      let text = decoder.decode(raw)
      if (enc === 'utf-8-sig' && text.charCodeAt(0) === 0xfeff) {
        text = text.slice(1)
      }
      text = text.replace(/\r\n?/g, '\n')
      return { text, encoding: enc, bytes: raw.length }
    } catch {
      // try next encoding
    }
  }
  throw new Error(`无法识别文件编码：${path}`)
}

export function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, '')
}

/** Remove XML-invalid control characters but keep every visible character. */
export function cleanXmlText(value: string): string {
  return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
}

export function escapeXml(value: string): string {
  return cleanXmlText(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export function unescapeXml(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(parseInt(dec, 10)))
}
