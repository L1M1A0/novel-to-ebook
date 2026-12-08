import { mkdir, writeFile } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { decodeTextFile } from './encoding'
import {
  splitBlocks,
  inspectSource,
  buildWarnings
} from './source'
import { buildDocx } from './docx'
import { convertDocxToEpub, epubOutputPath } from './epub'
import {
  verifyGeneratedDocx,
  verifySourcePreserved,
  verifyEpubAgainstDocx
} from './verify'
import type {
  ConvertRequest,
  JobResult,
  Phase,
  ProgressEvent,
  VerificationReport
} from './types'

class CancelledError extends Error {
  constructor() {
    super('任务已取消')
    this.name = 'CancelledError'
  }
}

function cleanTitle(filePath: string, overrides?: Record<string, string>): string {
  const fallback = basename(filePath, extname(filePath))
  return (overrides?.[filePath] || fallback).replace('（目录版）', '').trim() || fallback
}

export async function processFile(
  request: ConvertRequest,
  file: string,
  jobId: string,
  emit: (event: ProgressEvent) => void,
  signal?: AbortSignal
): Promise<JobResult> {
  const check = () => {
    if (signal?.aborted) throw new CancelledError()
  }
  const report = (
    phase: Phase,
    percent: number,
    message: string
  ) => emit({ jobId, file, phase, percent, message })

  const title = cleanTitle(file, request.titleOverrides)
  const outputs: string[] = []
  const warnings: string[] = []
  let verification: VerificationReport | undefined
  let inspection: JobResult['inspection']

  try {
    await mkdir(request.outputDir, { recursive: true })
    report('reading', 2, `读取 ${basename(file)}`)

    let docxPath: string | undefined
    if (request.mode === 'txt') {
      const decoded = await decodeTextFile(file)
      check()
      report('inspecting', 12, `识别章节（${decoded.encoding}）`)
      const blocks = splitBlocks(decoded.text)
      inspection = inspectSource(file, decoded.text, decoded, blocks)
      warnings.push(...buildWarnings(inspection))
      check()

      report('docx', 25, `生成 DOCX，共 ${inspection.chapters} 个章节`)
      docxPath = join(request.outputDir, `${title}（目录版）.docx`)
      const built = await buildDocx(title, blocks)
      await writeFile(docxPath, built.buffer)
      outputs.push(docxPath)
      warnings.push(`目录 ${built.tocEntries} 项，正文 ${built.bodyParagraphs} 段`)

      report('verifying', 45, '校验 DOCX 结构与原文完整性')
      const structure = await verifyGeneratedDocx(docxPath)
      const fidelity = await verifySourcePreserved(file, docxPath)
      verification = {
        ...structure,
        chars: fidelity.chars,
        sourcePreserved: fidelity.sourcePreserved,
        textMatch: fidelity.textMatch,
        details: [...structure.details, ...fidelity.details]
      }
      if (!verification.structureOk) throw new Error('DOCX 结构校验未通过')
      if (!verification.sourcePreserved) throw new Error('原文完整性校验未通过')
      check()
    } else {
      docxPath = file
      outputs.push(file)
      report('verifying', 20, '读取现有 DOCX')
    }

    if (request.format !== 'docx') {
      report('epub', request.mode === 'txt' ? 70 : 40, '生成 EPUB3')
      const epubPath = epubOutputPath(docxPath!, request.outputDir)
      const epub = await convertDocxToEpub(docxPath!, epubPath)
      outputs.push(epubPath)
      warnings.push(`EPUB 目录 ${epub.toc} 项，章节 ${epub.chapters} 个`)

      report('verifying', request.mode === 'txt' ? 88 : 75, '校验 EPUB 目录与全文')
      const epubReport = await verifyEpubAgainstDocx(epubPath, docxPath!)
      verification = verification
        ? {
            ...verification,
            toc: epubReport.toc,
            chapters: epubReport.chapters,
            blocks: epubReport.blocks,
            linksOk: epubReport.linksOk,
            textMatch: verification.textMatch && epubReport.textMatch,
            details: [...verification.details, ...epubReport.details]
          }
        : epubReport
      check()
    }

    report('done', 100, '完成')
    return {
      jobId,
      file,
      title,
      ok: true,
      phase: 'done',
      message: '转换完成',
      inspection,
      outputs,
      verification,
      warnings
    }
  } catch (error) {
    const cancelled = error instanceof CancelledError
    const message = error instanceof Error ? error.message : String(error)
    report(cancelled ? 'cancelled' : 'error', 100, message)
    return {
      jobId,
      file,
      title,
      ok: false,
      phase: cancelled ? 'cancelled' : 'error',
      message,
      inspection,
      outputs,
      verification,
      warnings
    }
  }
}
