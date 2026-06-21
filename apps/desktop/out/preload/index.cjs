"use strict";
const electron = require("electron");
electron.contextBridge.exposeInMainWorld("helios", {
  platform: process.platform
});
