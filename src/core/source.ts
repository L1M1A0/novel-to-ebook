import type { Heading, SourceInspection } from './types'

export const NUM = '零一二三四五六七八九十百千万两0-9'
export const VOLUME = new RegExp(`^第[${NUM}]+卷\\s+\\S+$`)
export const CHAPTER = new RegExp(`^(?:第[${NUM}]+卷\\s+\\S+\\s+)?第[${NUM}]+章\\s*.+$`)
export const SIGNATURE = /^###\S+###$/
export const CHAPTER_MARKER = new RegExp(`第[${NUM}]+章`, 'g')
export const CHAPTER_AT_START = new RegExp(`^第[${NUM}]+章`)

const DIGITS: Record<string, number> = {
  零: 0, 一: 1, 二: 2, 三: 3, 四: 4,
  五: 5, 六: 6, 七: 7, 八: 8, 九: 9
}

export interface Block {
  id: string
  text: string
}

export function cn2num(value: string): number {
  if (/^\d+$/.test(value)) return Number(value)
  if (value === '两') return 2
  let total = 0
  let section = 0
  let number = 0
  for (const ch of value) {
    if (ch in DIGITS) {
      number = DIGITS[ch]
    } else if (ch === '十') {
      section += (number || 1) * 10
      number = 0
    } else if (ch === '百') {
      section += (number || 1) * 100
      number = 0
    } else if (ch === '千') {
      section += (number || 1) * 1000
      number = 0
    } else if (ch === '万') {
      total += (section + number || 1) * 10000
      section = 0
      number = 0
    }
  }
  return total + section + number
}

export function countMarkers(text: string): number {
  return (text.match(new RegExp(CHAPTER_MARKER.source, 'g')) || []).length
}

/** Same block segmentation as build_source_blocks.py for plain TXT. */
export function splitBlocks(text: string): Block[] {
  const parts = text.split(/\n\s*\n/)
  const blocks: Block[] = []
  let seq = 0
  for (const part of parts) {
    const para = part.replace(/^\n+/, '').replace(/\n+$/, '')
    if (para.trim()) {
      seq += 1
      blocks.push({ id: `b-${String(seq).padStart(4, '0')}`, text: para })
    }
  }
  return blocks
}

export function classifyHeading(text: string): 1 | 2 | null {
  const value = text.trim()
  if (VOLUME.test(value) && value.length <= 20) return 1
  if (value === '番外篇') return 1
  if (CHAPTER.test(value) && value.length <= 60 && countMarkers(value) === 1) return 2
  if (SIGNATURE.test(value) && value.length <= 30) return 2
  return null
}

export function cleanText(text: string): string {
  return text.replace(/[\r\n]+$/, '').replace(/^[ \u3000\u00a0]+/, '')
}

/** Split a long paragraph at punctuation without deleting a single character. */
export function splitLong(text: string, limit = 450): string[] {
  if (text.length <= limit) return [text]
  const parts: string[] = []
  let rest = text
  while (rest.length > limit) {
    const window = rest.slice(0, limit)
    let cut = -1
    for (const mark of ['。', '！', '？', '；']) {
      cut = Math.max(cut, window.lastIndexOf(mark))
    }
    cut = cut < Math.floor(limit / 2) ? limit : cut + 1
    parts.push(rest.slice(0, cut))
    rest = rest.slice(cut)
  }
  parts.push(rest)
  return parts
}

export function buildHeadings(
  blocks: Block[]
): { headings: Heading[]; levelByBlock: Map<string, 1 | 2> } {
  const headings: Heading[] = []
  const levelByBlock = new Map<string, 1 | 2>()
  let lastHeadingText: string | null = null
  let bodySinceHeading = false

  for (const block of blocks) {
    let level = classifyHeading(block.text)
    const text = cleanText(block.text).trim()
    if (level && text === lastHeadingText && !bodySinceHeading) {
      level = null
    }
    if (level) {
      headings.push({
        id: `section-${headings.length + 1}`,
        level,
        title: text,
        blockId: block.id
      })
      levelByBlock.set(block.id, level)
      lastHeadingText = text
      bodySinceHeading = false
    } else if (text) {
      bodySinceHeading = true
    }
  }
  if (headings.length === 0) {
    throw new Error('未识别到任何章节标题，请检查文本格式')
  }
  return { headings, levelByBlock }
}

export function inspectSource(
  file: string,
  text: string,
  meta: { encoding: string; bytes: number },
  blocks: Block[]
): SourceInspection {
  const lines = text.split('\n')
  const volumes: Array<[number, string]> = []
  const chapters: Array<[number, string]> = []
  const sigs: Array<[number, string]> = []
  const fanwai: Array<[number, string]> = []
  const suspiciousBody: Array<[number, string]> = []
  const oddHeadings: Array<[number, string]> = []

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i]
    const s = raw.trim()
    if (VOLUME.test(s) && s.length <= 20) volumes.push([i, s])
    if (CHAPTER.test(s) && s.length <= 60 && countMarkers(s) === 1) {
      chapters.push([i, s])
      if (s.length > 45) oddHeadings.push([i, s])
    }
    if (SIGNATURE.test(s)) sigs.push([i, s])
    if (s === '番外篇' && s.length < 20) fanwai.push([i, s])
    if (
      CHAPTER_AT_START.test(s) &&
      s.length <= 60 &&
      new RegExp(CHAPTER_MARKER.source, 'g').test(s.slice(1))
    ) {
      suspiciousBody.push([i, s])
    }
  }

  const seen = new Map<number, string[]>()
  const nums: number[] = []
  for (const [, heading] of chapters) {
    const match = heading.match(new RegExp(`第([${NUM}]+)章`))
    if (match) {
      const n = cn2num(match[1])
      nums.push(n)
      const list = seen.get(n) || []
      list.push(heading)
      seen.set(n, list)
    }
  }
  const duplicates: Record<number, string[]> = {}
  for (const [n, list] of seen) {
    if (list.length > 1) duplicates[n] = list
  }
  const missing: number[] = []
  if (nums.length) {
    const min = Math.min(...nums)
    const max = Math.max(...nums)
    for (let n = min; n <= max; n += 1) {
      if (!seen.has(n)) missing.push(n)
    }
  }

  return {
    file,
    encoding: meta.encoding,
    bytes: meta.bytes,
    lines: lines.length,
    chars: text.length,
    blocks: blocks.length,
    volumes: volumes.length,
    chapters: chapters.length,
    signatures: sigs.length,
    fanwai: fanwai.length,
    range: nums.length ? [Math.min(...nums), Math.max(...nums)] : null,
    duplicates,
    missing: missing.slice(0, 40),
    special: { amp: (text.match(/&/g) || []).length, lt: (text.match(/</g) || []).length, gt: (text.match(/>/g) || []).length },
    placeholderCollision: {
      '\ue001': (text.match(/\ue001/g) || []).length,
      '\ue002': (text.match(/\ue002/g) || []).length,
      '\ue003': (text.match(/\ue003/g) || []).length
    },
    suspiciousBody: suspiciousBody.slice(0, 10),
    oddHeadings
  }
}

export function buildWarnings(inspection: SourceInspection): string[] {
  const warnings: string[] = []
  if (inspection.chapters === 0) warnings.push('未识别到章节标题，将只生成正文')
  if (Object.keys(inspection.duplicates).length) {
    warnings.push(`发现 ${Object.keys(inspection.duplicates).length} 个重复章号，已按原文保留`)
  }
  if (inspection.missing.length) {
    warnings.push(`发现 ${inspection.missing.length} 个缺号，已按原文保留`)
  }
  if (inspection.oddHeadings.length) {
    warnings.push(`发现 ${inspection.oddHeadings.length} 个异常长标题，已按原文保留`)
  }
  if (inspection.suspiciousBody.length) {
    warnings.push(`发现 ${inspection.suspiciousBody.length} 行含多个章号，已作为正文保留`)
  }
  if (inspection.special.amp || inspection.special.lt || inspection.special.gt) {
    warnings.push('原文含 & < > 特殊字符，已原样转义保留')
  }
  return warnings
}
