import { app, BrowserWindow, ipcMain, dialog, shell } from 'electron'
import { join } from 'node:path'
import { processFile } from '../core/pipeline'
import type { ConvertRequest, JobResult, ProgressEvent } from '../core/types'

let mainWindow: BrowserWindow | null = null
let currentController: AbortController | null = null

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1080,
    height: 760,
    minWidth: 860,
    minHeight: 620,
    title: '小说转电子书',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(() => {
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

ipcMain.handle('app:info', () => ({
  version: app.getVersion(),
  platform: process.platform,
  defaultOutputDir: join(app.getPath('downloads'), 'novel-to-ebook')
}))

ipcMain.handle('dialog:selectFiles', async (_event, mode: 'txt' | 'docx') => {
  if (!mainWindow) return []
  const result = await dialog.showOpenDialog(mainWindow, {
    title: mode === 'txt' ? '选择小说 TXT 文件' : '选择 DOCX 文件',
    properties: ['openFile', 'multiSelections'],
    filters: mode === 'txt'
      ? [{ name: '文本文件', extensions: ['txt', 'md'] }, { name: '所有文件', extensions: ['*'] }]
      : [{ name: 'Word 文档', extensions: ['docx'] }, { name: '所有文件', extensions: ['*'] }]
  })
  return result.canceled ? [] : result.filePaths
})

ipcMain.handle('dialog:selectDirectory', async () => {
  if (!mainWindow) return null
  const result = await dialog.showOpenDialog(mainWindow, {
    title: '选择输出目录',
    properties: ['openDirectory', 'createDirectory']
  })
  return result.canceled ? null : result.filePaths[0]
})

ipcMain.handle('app:openPath', async (_event, target: string) => {
  const error = await shell.openPath(target)
  return error || null
})

ipcMain.handle('app:showItem', async (_event, target: string) => {
  shell.showItemInFolder(target)
})

ipcMain.handle('job:cancel', async () => {
  currentController?.abort()
  return true
})

ipcMain.handle('job:start', async (event, request: ConvertRequest): Promise<JobResult[]> => {
  currentController = new AbortController()
  const signal = currentController.signal
  const emit = (progress: ProgressEvent) => {
    event.sender.send('job:progress', progress)
  }

  const results: JobResult[] = []
  for (let i = 0; i < request.files.length; i += 1) {
    if (signal.aborted) break
    emit({
      jobId: `batch-${i}`,
      file: request.files[i],
      phase: 'queued',
      percent: 0,
      message: `队列 ${i + 1}/${request.files.length}`
    })
    const result = await processFile(request, request.files[i], `job-${i + 1}`, emit, signal)
    results.push(result)
    if (!result.ok && result.phase !== 'cancelled') {
      // Continue with the remaining files; the UI reports every failure.
      continue
    }
  }
  currentController = null
  return results
})
