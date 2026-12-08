import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { ConvertRequest, JobResult, ProgressEvent } from '../core/types'

export interface AppApi {
  info(): Promise<{ version: string; platform: string; defaultOutputDir: string }>
  selectFiles(mode: 'txt' | 'docx'): Promise<string[]>
  selectDirectory(): Promise<string | null>
  openPath(target: string): Promise<string | null>
  showItem(target: string): Promise<void>
  getPathForFile(file: File): string
  start(request: ConvertRequest): Promise<JobResult[]>
  cancel(): Promise<boolean>
  onProgress(listener: (event: ProgressEvent) => void): () => void
}

const api: AppApi = {
  info: () => ipcRenderer.invoke('app:info'),
  selectFiles: (mode) => ipcRenderer.invoke('dialog:selectFiles', mode),
  selectDirectory: () => ipcRenderer.invoke('dialog:selectDirectory'),
  openPath: (target) => ipcRenderer.invoke('app:openPath', target),
  showItem: (target) => ipcRenderer.invoke('app:showItem', target),
  getPathForFile: (file) => webUtils.getPathForFile(file),
  start: (request) => ipcRenderer.invoke('job:start', request),
  cancel: () => ipcRenderer.invoke('job:cancel'),
  onProgress: (listener) => {
    const handler = (_event: unknown, progress: ProgressEvent) => listener(progress)
    ipcRenderer.on('job:progress', handler)
    return () => ipcRenderer.removeListener('job:progress', handler)
  }
}

contextBridge.exposeInMainWorld('api', api)
