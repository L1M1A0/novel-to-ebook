export type OutputFormat = 'docx' | 'epub' | 'both'

export type JobMode = 'txt' | 'docx'

export interface ConvertRequest {
  files: string[]
  mode: JobMode
  outputDir: string
  format: OutputFormat
  titleOverrides?: Record<string, string>
}

export type Phase =
  | 'queued'
  | 'reading'
  | 'inspecting'
  | 'docx'
  | 'epub'
  | 'verifying'
  | 'done'
  | 'error'
  | 'cancelled'

export interface ProgressEvent {
  jobId: string
  file: string
  phase: Phase
  percent: number
  message: string
}

export interface Heading {
  id: string
  level: 1 | 2
  title: string
  blockId: string
}

export interface SourceInspection {
  file: string
  encoding: string
  bytes: number
  lines: number
  chars: number
  blocks: number
  volumes: number
  chapters: number
  signatures: number
  fanwai: number
  range: [number, number] | null
  duplicates: Record<number, string[]>
  missing: number[]
  special: { amp: number; lt: number; gt: number }
  placeholderCollision: Record<string, number>
  suspiciousBody: Array<[number, string]>
  oddHeadings: Array<[number, string]>
}

export interface JobResult {
  jobId: string
  file: string
  title: string
  ok: boolean
  phase: Phase
  message: string
  inspection?: SourceInspection
  outputs: string[]
  verification?: VerificationReport
  warnings: string[]
}

export interface VerificationReport {
  chars: number
  toc: number
  chapters: number
  blocks: number
  sourcePreserved: boolean
  structureOk: boolean
  linksOk: boolean
  textMatch: boolean
  details: string[]
}
