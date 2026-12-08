import JSZip from 'jszip'
import type { Block } from './source'
import { buildHeadings, cleanText, splitLong } from './source'
import type { Heading } from './types'
import { escapeXml } from './encoding'

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

const FONT = '<w:rFonts w:ascii="宋体" w:hAnsi="宋体" w:eastAsia="宋体" w:cs="宋体"/>'
const TOC_RUN = `${FONT}<w:color w:val="222222"/><w:sz w:val="21"/>`
const BODY_RUN = `${FONT}<w:color w:val="222222"/><w:sz w:val="22"/>`
const H1_RUN = `${FONT}<w:b w:val="1"/><w:color w:val="1f1f1f"/><w:sz w:val="40"/>`
const H2_RUN = `${FONT}<w:b w:val="1"/><w:color w:val="1f1f1f"/><w:sz w:val="26"/>`

function fldBegin(): string {
  return '<w:r><w:fldChar w:fldCharType="begin"/></w:r>'
}
function fldSeparate(): string {
  return '<w:r><w:fldChar w:fldCharType="separate"/></w:r>'
}
function fldEnd(): string {
  return '<w:r><w:fldChar w:fldCharType="end"/></w:r>'
}
function instr(value: string): string {
  return `<w:r><w:instrText xml:space="preserve">${value}</w:instrText></w:r>`
}

function tocEntry(heading: Heading, withTocBegin: boolean, withTocEnd: boolean): string {
  const style = heading.level === 1 ? 'TOC1' : 'TOC2'
  const left = heading.level === 1 ? '0' : '420'
  return [
    '<w:p><w:pPr>',
    `<w:pStyle w:val="${style}"/>`,
    '<w:tabs><w:tab w:val="right" w:leader="dot" w:pos="9072"/></w:tabs>',
    `<w:ind w:left="${left}"/>`,
    '</w:pPr>',
    withTocBegin
      ? fldBegin() + instr(' TOC \\o "1-2" \\h \\z \\u ') + fldSeparate()
      : '',
    fldBegin(),
    instr(` HYPERLINK \\l "${heading.id}" `),
    fldSeparate(),
    `<w:r><w:rPr>${TOC_RUN}</w:rPr><w:t>${escapeXml(heading.title)}</w:t></w:r>`,
    fldEnd(),
    '<w:r><w:tab/></w:r>',
    fldBegin(),
    instr(` PAGEREF ${heading.id} \\h `),
    fldSeparate(),
    '<w:r><w:t>1</w:t></w:r>',
    fldEnd(),
    withTocEnd ? fldEnd() : '',
    '</w:p>'
  ].join('')
}

function buildHeadingParagraph(heading: Heading, bookmarkId: number): string {
  const style = heading.level === 1 ? 'Heading1' : 'Heading2'
  const run = heading.level === 1 ? H1_RUN : H2_RUN
  const outline = heading.level === 1 ? '0' : '1'
  return [
    '<w:p><w:pPr>',
    `<w:pStyle w:val="${style}"/>`,
    '<w:keepNext w:val="1"/><w:keepLines w:val="1"/>',
    '<w:spacing w:before="360" w:after="240"/>',
    `<w:jc w:val="${heading.level === 1 ? 'center' : 'left'}"/>`,
    `<w:outlineLvl w:val="${outline}"/>`,
    '</w:pPr>',
    `<w:bookmarkStart w:id="${bookmarkId}" w:name="${heading.id}"/>`,
    `<w:r><w:rPr>${run}</w:rPr><w:t>${escapeXml(heading.title)}</w:t></w:r>`,
    `<w:bookmarkEnd w:id="${bookmarkId}"/>`,
    '</w:p>'
  ].join('')
}

function bodyParagraph(text: string): string {
  return [
    '<w:p><w:pPr>',
    '<w:spacing w:before="80" w:after="80"/>',
    '<w:ind w:firstLine="480" w:firstLineChars="200"/>',
    '<w:jc w:val="both"/>',
    '</w:pPr>',
    `<w:r><w:rPr>${BODY_RUN}</w:rPr><w:t>${escapeXml(text)}</w:t></w:r>`,
    '</w:p>'
  ].join('')
}

function sectionBreak(): string {
  return '<w:p><w:pPr><w:sectPr><w:type w:val="nextPage"/>' + pageSetup() + '</w:sectPr></w:pPr></w:p>'
}

function pageSetup(): string {
  return [
    '<w:pgSz w:w="11906" w:h="16838"/>',
    '<w:pgMar w:top="1417" w:right="1417" w:bottom="1417" w:left="1417" w:header="851" w:footer="992" w:gutter="0"/>'
  ].join('')
}

function stylesXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="${W_NS}">
<w:docDefaults><w:rPrDefault><w:rPr>${FONT}<w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="en-US" w:eastAsia="zh-CN"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr/></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:pPr><w:spacing w:after="0" w:line="360"/></w:pPr><w:rPr>${FONT}<w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat w:val="1"/><w:pPr><w:keepNext w:val="1"/><w:keepLines w:val="1"/><w:spacing w:before="360" w:after="240"/><w:jc w:val="center"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b w:val="1"/><w:color w:val="1f1f1f"/><w:sz w:val="40"/><w:szCs w:val="40"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat w:val="1"/><w:pPr><w:keepNext w:val="1"/><w:keepLines w:val="1"/><w:spacing w:before="240" w:after="120"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b w:val="1"/><w:color w:val="1f1f1f"/><w:sz w:val="26"/><w:szCs w:val="26"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="TOC1"><w:name w:val="toc 1"/><w:basedOn w:val="Normal"/><w:qFormat w:val="1"/><w:pPr><w:tabs><w:tab w:val="right" w:leader="dot" w:pos="9072"/></w:tabs><w:spacing w:after="120"/><w:ind w:left="0"/></w:pPr><w:rPr>${FONT}<w:sz w:val="21"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="TOC2"><w:name w:val="toc 2"/><w:basedOn w:val="Normal"/><w:qFormat w:val="1"/><w:pPr><w:tabs><w:tab w:val="right" w:leader="dot" w:pos="9072"/></w:tabs><w:spacing w:after="60"/><w:ind w:left="420"/></w:pPr><w:rPr>${FONT}<w:sz w:val="21"/></w:rPr></w:style>
</w:styles>`
}

function contentTypesXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>
<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
</Types>`
}

function rootRels(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>
</Relationships>`
}

function coreXml(title: string): string {
  const now = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
<dc:title>${escapeXml(title)}</dc:title><dc:creator>NovelToEbook</dc:creator>
<dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created>
<dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified>
</cp:coreProperties>`
}

function appXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">
<Application>NovelToEbook</Application><DocSecurity>0</DocSecurity><ScaleCrop>false</ScaleCrop>
</Properties>`
}

export interface DocxBuildResult {
  buffer: Buffer
  headings: Heading[]
  blocks: number
  tocEntries: number
  bodyParagraphs: number
}

/** Build a DOCX with a native Word TOC field and real Heading styles. */
export async function buildDocx(title: string, blocks: Block[]): Promise<DocxBuildResult> {
  const { headings, levelByBlock } = buildHeadings(blocks)
  const tocParts: string[] = []
  const bodyParts: string[] = []

  headings.forEach((heading, index) => {
    tocParts.push(tocEntry(
      heading,
      index === 0,
      index === headings.length - 1
    ))
  })

  let bodyParagraphs = 0
  for (const block of blocks) {
    const level = levelByBlock.get(block.id)
    if (level) {
      const heading = headings.find((item) => item.blockId === block.id)
      if (heading) bodyParts.push(buildHeadingParagraph(heading, headings.indexOf(heading) + 1))
      continue
    }
    const text = cleanText(block.text)
    if (!text) continue
    for (const piece of splitLong(text)) {
      bodyParts.push(bodyParagraph(piece))
      bodyParagraphs += 1
    }
  }

  const tocTitle = '<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:after="360"/></w:pPr>' +
    `<w:r><w:rPr>${FONT}<w:b w:val="1"/><w:color w:val="1f1f1f"/><w:sz w:val="40"/></w:rPr><w:t>目录</w:t></w:r></w:p>`

  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${W_NS}" xmlns:r="${R_NS}"><w:body>
${tocTitle}${tocParts.join('')}${sectionBreak()}${bodyParts.join('')}
<w:sectPr>${pageSetup()}</w:sectPr>
</w:body></w:document>`

  const zip = new JSZip()
  zip.file('[Content_Types].xml', contentTypesXml())
  zip.file('_rels/.rels', rootRels())
  zip.file('word/_rels/document.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>`)
  zip.file('word/document.xml', document)
  zip.file('word/styles.xml', stylesXml())
  zip.file('word/settings.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:settings xmlns:w="${W_NS}"><w:updateFields w:val="true"/></w:settings>`)
  zip.file('docProps/core.xml', coreXml(title))
  zip.file('docProps/app.xml', appXml())

  const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
  return { buffer, headings, blocks: blocks.length, tocEntries: headings.length, bodyParagraphs }
}
