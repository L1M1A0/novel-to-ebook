import { useCallback, useEffect, useMemo, useState } from 'react'
import type {
  ConvertRequest,
  JobMode,
  JobResult,
  OutputFormat,
  ProgressEvent,
  VerificationReport
} from '../core/types'

type AppInfo = { version: string; platform: string; defaultOutputDir: string }

function basename(path: string): string {
  return path.split(/[\\/]/).pop() || path
}

function parentDir(path: string): string {
  const normalized = path.replace(/\//g, '\\')
  const index = normalized.lastIndexOf('\\')
  if (index < 0) return ''
  return index === 2 ? normalized.slice(0, 3) : normalized.slice(0, index)
}

function commonParentDir(paths: string[]): string {
  if (!paths.length) return ''
  const dirs = paths.map(parentDir)
  if (dirs.length === 1) return dirs[0]
  const segments = dirs.map((dir) => dir.replace(/\//g, '\\').split('\\'))
  const common: string[] = []
  for (let i = 0; i < segments[0].length; i += 1) {
    const part = segments[0][i]
    if (segments.every((parts) => parts[i]?.toLowerCase() === part.toLowerCase())) {
      common.push(part)
    } else {
      break
    }
  }
  return common.join('\\') || dirs[0]
}

const phaseLabel: Record<string, string> = {
  queued: '排队',
  reading: '读取',
  inspecting: '识别章节',
  docx: '生成 DOCX',
  epub: '生成 EPUB',
  verifying: '校验',
  done: '完成',
  error: '失败',
  cancelled: '已取消'
}

export default function App() {
  const [info, setInfo] = useState<AppInfo | null>(null)
  const [mode, setMode] = useState<JobMode>('txt')
  const [format, setFormat] = useState<OutputFormat>('both')
  const [files, setFiles] = useState<string[]>([])
  const [outputDir, setOutputDir] = useState('')
  const [outputDirManuallySet, setOutputDirManuallySet] = useState(false)
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState<Record<string, ProgressEvent>>({})
  const [results, setResults] = useState<JobResult[]>([])
  const [logs, setLogs] = useState<string[]>([])
  const [dragging, setDragging] = useState(false)

  useEffect(() => {
    let dispose = () => {}
    window.api.info().then((value) => {
      setInfo(value)
      setOutputDir((current) => current || value.defaultOutputDir)
    })
    dispose = window.api.onProgress((event) => {
      setProgress((prev) => ({ ...prev, [event.file]: event }))
      setLogs((prev) => [...prev.slice(-199), `[${phaseLabel[event.phase] || event.phase}] ${basename(event.file)}：${event.message}`])
    })
    return () => dispose()
  }, [])

  const applyFiles = useCallback((picked: string[], nextMode?: JobMode) => {
    if (!picked.length) return
    setFiles(picked)
    if (nextMode) setMode(nextMode)
    if (!outputDirManuallySet) setOutputDir(commonParentDir(picked))
  }, [outputDirManuallySet])

  const pickFiles = useCallback(async () => {
    const picked = await window.api.selectFiles(mode)
    applyFiles(picked)
  }, [mode, applyFiles])

  const pickDirectory = useCallback(async () => {
    const picked = await window.api.selectDirectory()
    if (picked) {
      setOutputDir(picked)
      setOutputDirManuallySet(true)
    }
  }, [])

  const followFiles = useCallback(() => {
    if (!files.length) return
    setOutputDir(commonParentDir(files))
    setOutputDirManuallySet(false)
  }, [files])

  const start = useCallback(async () => {
    if (!files.length || !outputDir || running) return
    setRunning(true)
    setResults([])
    setProgress({})
    setLogs((prev) => [...prev.slice(-199), `开始处理 ${files.length} 个文件`])
    const request: ConvertRequest = { files, mode, outputDir, format }
    try {
      const batch = await window.api.start(request)
      setResults(batch)
      setLogs((prev) => [
        ...prev.slice(-199),
        `处理结束：成功 ${batch.filter((r) => r.ok).length} / ${batch.length}`
      ])
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      setLogs((prev) => [...prev.slice(-199), `发生错误：${message}`])
    } finally {
      setRunning(false)
    }
  }, [files, mode, outputDir, format, running])

  const cancel = useCallback(async () => {
    await window.api.cancel()
    setLogs((prev) => [...prev.slice(-199), '已请求取消，当前步骤结束后停止'])
  }, [])

  const onDrop = useCallback(async (event: React.DragEvent) => {
    event.preventDefault()
    setDragging(false)
    const paths = Array.from(event.dataTransfer.files)
      .map((file) => window.api.getPathForFile(file))
      .filter((path): path is string => Boolean(path))
    if (paths.length) {
      applyFiles(paths, paths.every((p) => p.toLowerCase().endsWith('.docx')) ? 'docx' : 'txt')
    }
  }, [applyFiles])

  const summary = useMemo(() => {
    const ok = results.filter((r) => r.ok).length
    return { ok, failed: results.length - ok }
  }, [results])

  return (
    <div className="app">
      <header className="topbar">
        <div>
          <h1>小说转电子书</h1>
          <p>TXT → 带可跳转目录的 DOCX → EPUB3，全程离线、文字不删减</p>
        </div>
        <span className="version">v{info?.version || '—'}</span>
      </header>

      <main>
        <section className="card">
          <div className="row">
            <div className="field">
              <label>处理模式</label>
              <div className="segmented">
                <button className={mode === 'txt' ? 'active' : ''} onClick={() => { setMode('txt'); setFiles([]) }}>TXT → DOCX / EPUB</button>
                <button className={mode === 'docx' ? 'active' : ''} onClick={() => { setMode('docx'); setFiles([]) }}>DOCX → EPUB</button>
              </div>
            </div>
            <div className="field">
              <label>输出格式</label>
              <div className="segmented">
                <button className={format === 'docx' ? 'active' : ''} disabled={mode === 'docx'} onClick={() => setFormat('docx')}>仅 DOCX</button>
                <button className={format === 'epub' ? 'active' : ''} onClick={() => setFormat('epub')}>仅 EPUB</button>
                <button className={format === 'both' ? 'active' : ''} disabled={mode === 'docx'} onClick={() => setFormat('both')}>DOCX + EPUB</button>
              </div>
            </div>
          </div>

          <div
            className={`dropzone ${dragging ? 'dragging' : ''}`}
            onDragOver={(event) => { event.preventDefault(); setDragging(true) }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            onClick={pickFiles}
          >
            <strong>点击选择或拖拽文件到此处</strong>
            <span>{mode === 'txt' ? '支持 TXT / MD，可多选批量处理' : '支持 DOCX，可多选批量处理'}</span>
          </div>

          {files.length > 0 && (
            <ul className="file-list">
              {files.map((file) => {
                const event = progress[file]
                return (
                  <li key={file}>
                    <span className="file-name" title={file}>{basename(file)}</span>
                    {event && <span className={`chip ${event.phase}`}>{phaseLabel[event.phase]} {event.percent}%</span>}
                    {event && <div className="bar"><i style={{ width: `${event.percent}%` }} /></div>}
                  </li>
                )
              })}
            </ul>
          )}

          <div className="row output-row">
            <div className="field grow">
              <label>
                输出目录
                {files.length > 0 && (
                  <span className="hint">{outputDirManuallySet ? '（已手动指定）' : '（默认：导入文件所在目录）'}</span>
                )}
              </label>
              <input
                value={outputDir}
                onChange={(event) => {
                  setOutputDir(event.target.value)
                  setOutputDirManuallySet(true)
                }}
                placeholder="选择输出目录"
              />
            </div>
            <button className="secondary" onClick={pickDirectory}>浏览…</button>
            <button className="ghost" onClick={followFiles} disabled={!files.length}>跟随文件目录</button>
          </div>

          <div className="actions">
            <button className="primary" onClick={start} disabled={!files.length || !outputDir || running}>
              {running ? '处理中…' : `开始转换（${files.length}）`}
            </button>
            <button className="danger" onClick={cancel} disabled={!running}>取消</button>
            <button className="ghost" onClick={() => window.api.openPath(outputDir)} disabled={!outputDir}>打开输出目录</button>
          </div>
        </section>

        {results.length > 0 && (
          <section className="card">
            <div className="section-head">
              <h2>处理结果</h2>
              <span className="summary">成功 {summary.ok} · 失败 {summary.failed}</span>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>文件</th><th>状态</th><th>章节</th><th>目录</th><th>字符</th><th>产物</th></tr>
                </thead>
                <tbody>
                  {results.map((result) => (
                    <tr key={result.file}>
                      <td title={result.file}>{basename(result.file)}</td>
                      <td><span className={`chip ${result.phase}`}>{phaseLabel[result.phase]}</span></td>
                      <td>{result.inspection?.chapters ?? result.verification?.chapters ?? '—'}</td>
                      <td>{result.verification?.toc ?? '—'}</td>
                      <td>{result.verification?.chars ? result.verification.chars.toLocaleString() : '—'}</td>
                      <td className="outputs">
                        {result.outputs.map((output) => (
                          <button key={output} className="link" title={output} onClick={() => window.api.showItem(output)}>
                            {basename(output)}
                          </button>
                        ))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {results.some((r) => r.warnings.length > 0) && (
              <details className="warnings">
                <summary>原文异常与处理说明</summary>
                {results.map((result) => result.warnings.length > 0 && (
                  <div key={result.file}>
                    <strong>{basename(result.file)}</strong>
                    <ul>{result.warnings.map((warning, i) => <li key={i}>{warning}</li>)}</ul>
                  </div>
                ))}
              </details>
            )}
            {results.some((r) => r.verification) && (
              <details className="warnings">
                <summary>校验明细</summary>
                {results.filter((r) => r.verification).map((result) => (
                  <div key={result.file}>
                    <strong>{basename(result.file)}</strong>
                    <ul>{verificationLines(result.verification!).map((line, i) => <li key={i}>{line}</li>)}</ul>
                  </div>
                ))}
              </details>
            )}
          </section>
        )}

        <section className="card logs">
          <h2>运行日志</h2>
          <pre>{logs.length ? logs.join('\n') : '尚无日志'}</pre>
        </section>
      </main>
    </div>
  )
}

function verificationLines(report: VerificationReport): string[] {
  return report.details
}
