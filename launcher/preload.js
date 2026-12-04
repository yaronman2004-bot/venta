const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("venta", {
  auth: {
    status: () => ipcRenderer.invoke("auth:status"),
    signIn: (email, password) => ipcRenderer.invoke("auth:signIn", email, password),
    signUp: (email, password, name) => ipcRenderer.invoke("auth:signUp", email, password, name),
    reset: (email) => ipcRenderer.invoke("auth:reset", email),
    google: () => ipcRenderer.invoke("auth:google"),
    signOut: () => ipcRenderer.invoke("auth:signOut"),
    onChange: (cb) => ipcRenderer.on("venta:auth", (_e, r) => cb(r))
  },
  me: () => ipcRenderer.invoke("store:me"),
  checkout: (product) => ipcRenderer.invoke("store:checkout", product),
  status: () => ipcRenderer.invoke("venta:status"),
  checkUpdates: () => ipcRenderer.invoke("venta:checkUpdates"),
  onRefresh: (cb) => ipcRenderer.on("venta:refresh", () => cb()),
  launch: (kind) => ipcRenderer.invoke("venta:launch", kind),
  install: (kind) => ipcRenderer.invoke("venta:install", kind),
  cancel: (kind) => ipcRenderer.invoke("venta:cancel", kind),
  uninstall: (kind) => ipcRenderer.invoke("venta:uninstall", kind),
  locate: (kind) => ipcRenderer.invoke("venta:locate", kind),
  chooseLibrary: () => ipcRenderer.invoke("venta:chooseLibrary"),
  openFolder: (kind) => ipcRenderer.invoke("venta:openFolder", kind),
  openExternal: (url) => ipcRenderer.invoke("venta:openExternal", url),
  onProgress: (cb) => ipcRenderer.on("venta:progress", (_e, data) => cb(data)),
  onExit: (cb) => ipcRenderer.on("venta:exit", (_e, data) => cb(data))
});
