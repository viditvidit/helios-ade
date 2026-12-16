import { Box3, BufferAttribute, BufferGeometry, Group, Matrix4, Mesh, MeshStandardMaterial, Sphere, Vector3, type Object3D } from "three"
import type { WorkspaceAccess } from "@/shared/hosts"
import { decodeBase64 } from "./workspaceBytes"
import type { LengthUnit, WorkerModelData, WorkerRequest, WorkerResponse } from "./modelWorker"

export type { LengthUnit } from "./modelWorker"
export const unitSymbols: Record<LengthUnit, string> = { micron: "µm", millimeter: "mm", centimeter: "cm", meter: "m", inch: "in", foot: "ft" }
// `unit` is the file's declared length unit. STL and OBJ declare none, so the viewer asks.
export type ParsedModel = { object: Object3D; unit?: LengthUnit; zUp: boolean; triangles: number; box: Box3 }

const triangleLimit = 5_000_000
const tooManyTriangles = `The model has more than ${triangleLimit.toLocaleString()} triangles, so it is not previewed.`

// Small bounded LRU of worker-parsed CPU geometry so chat switches and reopened tabs skip IPC and re-parsing.
const maxCachedModels = 4
const maxCachedBytes = 64 * 1024 * 1024
const parsedCache = new Map<string, WorkerModelData>()
let cachedBytes = 0

function rememberParsed(key: string, data: WorkerModelData) {
  if (data.byteLength > maxCachedBytes) return
  const existing = parsedCache.get(key)
  if (existing) {
    cachedBytes -= existing.byteLength
    parsedCache.delete(key)
  }
  while (parsedCache.size >= maxCachedModels || cachedBytes + data.byteLength > maxCachedBytes) {
    const oldest = parsedCache.keys().next().value
    if (oldest === undefined) break
    cachedBytes -= parsedCache.get(oldest)!.byteLength
    parsedCache.delete(oldest)
  }
  parsedCache.set(key, data)
  cachedBytes += data.byteLength
}

export function evictCachedModel(key: string) {
  const existing = parsedCache.get(key)
  if (!existing) return
  cachedBytes -= existing.byteLength
  parsedCache.delete(key)
}

let worker: Worker | undefined
let nextRequestId = 1
const pending = new Map<number, { resolve: (data: WorkerModelData) => void; reject: (error: Error) => void }>()

function parseInWorker(extension: "stl" | "3mf" | "obj", raw: ArrayBuffer | string): Promise<WorkerModelData> {
  if (!worker) {
    worker = new Worker(new URL("./modelWorker.ts", import.meta.url), { type: "module" })
    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const response = event.data
      const entry = pending.get(response.id)
      if (!entry) return
      pending.delete(response.id)
      if ("error" in response) entry.reject(new Error(response.error))
      else entry.resolve(response.data)
    }
    worker.onerror = (event) => {
      const failure = new Error(event.message || "Model parser failed.")
      for (const entry of pending.values()) entry.reject(failure)
      pending.clear()
      worker?.terminate()
      worker = undefined
    }
  }
  const id = nextRequestId++
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    const message: WorkerRequest = { id, extension, raw }
    if (raw instanceof ArrayBuffer) worker!.postMessage(message, [raw])
    else worker!.postMessage(message)
  })
}

export function plainMaterial() {
  return new MeshStandardMaterial({ color: 0x9aa4b1, metalness: 0.05, roughness: 0.8, flatShading: true })
}

function buildFromWorkerData(data: WorkerModelData): ParsedModel {
  const material = plainMaterial()
  const geometries = data.meshes.map(mesh => {
    const geometry = new BufferGeometry()
    geometry.setAttribute("position", new BufferAttribute(mesh.positions, 3))
    if (mesh.indices) geometry.setIndex(new BufferAttribute(mesh.indices, 1))
    const boundingBox = new Box3(new Vector3(...mesh.min), new Vector3(...mesh.max))
    geometry.boundingBox = boundingBox
    geometry.boundingSphere = boundingBox.getBoundingSphere(new Sphere())
    return geometry
  })

  let object: Object3D
  if (data.instances.length === 1 && !data.instances[0].matrix) {
    const mesh = new Mesh(geometries[data.instances[0].mesh], material)
    mesh.matrixAutoUpdate = false
    mesh.updateMatrix()
    object = mesh
  } else {
    const group = new Group()
    const matrix = new Matrix4()
    for (const instance of data.instances) {
      const mesh = new Mesh(geometries[instance.mesh], material)
      if (instance.matrix) {
        matrix.fromArray(instance.matrix)
        mesh.applyMatrix4(matrix)
      }
      mesh.matrixAutoUpdate = false
      mesh.updateMatrix()
      group.add(mesh)
    }
    group.matrixAutoUpdate = false
    group.updateMatrix()
    object = group
  }
  object.updateMatrixWorld(true)
  return {
    object,
    unit: data.unit,
    zUp: data.zUp,
    triangles: data.triangles,
    box: new Box3(new Vector3(...data.min), new Vector3(...data.max)),
  }
}

function countTriangles(object: Object3D) {
  let triangles = 0
  object.traverse(child => {
    if (child instanceof Mesh) triangles += ((child.geometry as BufferGeometry).index ?? child.geometry.getAttribute("position")).count / 3
  })
  if (triangles > triangleLimit) throw new Error(tooManyTriangles)
  return triangles
}

async function parseGlb(raw: ArrayBuffer | string): Promise<ParsedModel> {
  const bytes = typeof raw === "string" ? decodeBase64(raw) : new Uint8Array(raw)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (bytes.length < 20 || view.getUint32(0, true) !== 0x46546c67 || view.getUint32(4, true) !== 2 || view.getUint32(16, true) !== 0x4e4f534a) {
    throw new Error("This file is not a glTF 2.0 binary model.")
  }
  const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + view.getUint32(12, true)))) as {
    buffers?: { uri?: string }[]; images?: { uri?: string }[]
  }
  // Embedded data stays inside the file; a referenced URI would fetch from disk or the network.
  if ([...json.buffers ?? [], ...json.images ?? []].some(({ uri }) => uri !== undefined && !uri.startsWith("data:"))) {
    throw new Error("This model references external files, which the preview doesn’t load.")
  }
  const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js")
  const buffer = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? bytes.buffer as ArrayBuffer : bytes.slice().buffer
  const { scene } = await new GLTFLoader().parseAsync(buffer, "")
  try {
    const triangles = countTriangles(scene)
    scene.updateMatrixWorld(true)
    const box = new Box3().setFromObject(scene)
    scene.traverse(child => { child.matrixAutoUpdate = false })
    return { object: scene, unit: "meter", zUp: false, triangles, box }
  } catch (error) {
    disposeObject(scene)
    throw error
  }
}

export function getCachedModel(cacheKey: string, path: string): ParsedModel | undefined {
  if (/\.glb$/i.test(path)) return undefined
  const cached = parsedCache.get(cacheKey)
  if (!cached) return undefined
  parsedCache.delete(cacheKey)
  parsedCache.set(cacheKey, cached)
  return buildFromWorkerData(cached)
}

export async function loadModel(
  invoke: WorkspaceAccess["invoke"],
  cacheKey: string,
  directory: string,
  path: string,
  forceReload = false,
): Promise<ParsedModel> {
  const extension = /\.([^.]+)$/.exec(path)?.[1].toLowerCase()
  if (extension !== "stl" && extension !== "3mf" && extension !== "obj" && extension !== "glb") {
    throw new Error("This model format is unavailable for preview.")
  }
  if (forceReload) evictCachedModel(cacheKey)
  if (extension !== "glb") {
    const cached = parsedCache.get(cacheKey)
    if (cached) {
      // Refresh LRU recency.
      parsedCache.delete(cacheKey)
      parsedCache.set(cacheKey, cached)
      return buildFromWorkerData(cached)
    }
  }
  const result = await invoke<ArrayBuffer | number[] | string>("project_model", { directory, path })
  const raw = typeof result === "string" || result instanceof ArrayBuffer ? result : Uint8Array.from(result).buffer
  if (extension === "glb") return parseGlb(raw)
  const data = await parseInWorker(extension, raw)
  rememberParsed(cacheKey, data)
  return buildFromWorkerData(data)
}

export function disposeObject(object: Object3D) {
  const geometries = new Set<BufferGeometry>()
  const materials = new Set<MeshStandardMaterial | { dispose(): void }>()
  object.traverse(child => {
    const { geometry, material } = child as Partial<Mesh>
    if (geometry) geometries.add(geometry)
    if (material) for (const item of [material].flat()) materials.add(item)
  })
  geometries.forEach(geometry => geometry.dispose())
  materials.forEach(item => {
    for (const value of Object.values(item)) if (value && typeof value === "object" && "isTexture" in value) (value as { dispose(): void }).dispose()
    item.dispose()
  })
}
