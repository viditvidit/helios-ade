import { contextBridge } from 'electron'

contextBridge.exposeInMainWorld('helios', {
  platform: process.platform,
})
