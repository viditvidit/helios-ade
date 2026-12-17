import { unzipSync } from "three/addons/libs/fflate.module.js"

export type LengthUnit = "micron" | "millimeter" | "centimeter" | "meter" | "inch" | "foot"
const validUnits = new Set<LengthUnit>(["micron", "millimeter", "centimeter", "meter", "inch", "foot"])

export type WorkerMesh = {
  positions: Float32Array
  indices?: Uint16Array | Uint32Array
  min: [number, number, number]
  max: [number, number, number]
}

export type WorkerInstance = {
  mesh: number
  /** Column-major 4x4 affine matrix, omitted when identity. */
  matrix?: number[]
}

export type WorkerModelData = {
  meshes: WorkerMesh[]
  instances: WorkerInstance[]
  unit?: LengthUnit
  zUp: boolean
  triangles: number
  min: [number, number, number]
  max: [number, number, number]
  byteLength: number
}

export type WorkerRequest = { id: number; extension: "stl" | "3mf" | "obj"; raw: ArrayBuffer | string }
export type WorkerResponse = { id: number; data: WorkerModelData } | { id: number; error: string }

// Bounds what a project file can make the renderer allocate after the native read limit.
const triangleLimit = 5_000_000
const modelXmlLimit = 192 * 1024 * 1024
const tooManyTriangles = `The model has more than ${triangleLimit.toLocaleString()} triangles, so it is not previewed.`

type Base64Uint8Array = Uint8ArrayConstructor & { fromBase64?: (input: string) => Uint8Array<ArrayBuffer> }

function toBytes(raw: ArrayBuffer | string): Uint8Array {
  if (typeof raw !== "string") return new Uint8Array(raw)
  const fromBase64 = (Uint8Array as Base64Uint8Array).fromBase64
  if (fromBase64) return fromBase64(raw)
  const decoded = atob(raw)
  const out = new Uint8Array(decoded.length)
  for (let i = 0; i < decoded.length; i++) out[i] = decoded.charCodeAt(i)
  return out
}

function emptyBounds(): [[number, number, number], [number, number, number]] {
  return [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]]
}

function expandPoint(min: [number, number, number], max: [number, number, number], x: number, y: number, z: number) {
  if (x < min[0]) min[0] = x
  if (y < min[1]) min[1] = y
  if (z < min[2]) min[2] = z
  if (x > max[0]) max[0] = x
  if (y > max[1]) max[1] = y
  if (z > max[2]) max[2] = z
}

function expandTransformed(min: [number, number, number], max: [number, number, number], positions: Float32Array, m: number[]) {
  const m0 = m[0], m1 = m[1], m2 = m[2], m4 = m[4], m5 = m[5], m6 = m[6], m8 = m[8], m9 = m[9], m10 = m[10], m12 = m[12], m13 = m[13], m14 = m[14]
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i], y = positions[i + 1], z = positions[i + 2]
    expandPoint(min, max, m0 * x + m4 * y + m8 * z + m12, m1 * x + m5 * y + m9 * z + m13, m2 * x + m6 * y + m10 * z + m14)
  }
}

function growFloat32(buffer: Float32Array, needed: number) {
  let next = buffer.length || 16384
  while (next < needed) next *= 2
  const grown = new Float32Array(next)
  grown.set(buffer)
  return grown
}

function growUint32(buffer: Uint32Array, needed: number) {
  let next = buffer.length || 16384
  while (next < needed) next *= 2
  const grown = new Uint32Array(next)
  grown.set(buffer)
  return grown
}

function shrinkIndices(indices: Uint32Array, count: number, vertexCount: number): Uint16Array | Uint32Array {
  if (vertexCount <= 65535) {
    const out = new Uint16Array(count)
    for (let i = 0; i < count; i++) out[i] = indices[i]
    return out
  }
  return indices.slice(0, count)
}

function isSpace(code: number) {
  return code === 32 || code === 9 || code === 13 || code === 10
}

// Fast ASCII float reader over UTF-8 bytes; falls back to Number() on scientific notation.
function readAsciiNumber(bytes: Uint8Array, start: number, end: number): [number, number] {
  let i = start
  while (i < end && (bytes[i] === 32 || bytes[i] === 9)) i++
  const tokenStart = i
  if (i >= end) return [NaN, i]
  let sign = 1
  if (bytes[i] === 45) { sign = -1; i++ }
  else if (bytes[i] === 43) i++
  let intPart = 0
  let digits = 0
  while (i < end) {
    const d = bytes[i] - 48
    if (d < 0 || d > 9) break
    intPart = intPart * 10 + d
    digits++
    i++
  }
  let frac = 0
  let scale = 1
  if (i < end && bytes[i] === 46) {
    i++
    while (i < end) {
      const d = bytes[i] - 48
      if (d < 0 || d > 9) break
      frac = frac * 10 + d
      scale *= 10
      digits++
      i++
    }
  }
  if (i < end && (bytes[i] === 101 || bytes[i] === 69)) {
    i++
    if (i < end && (bytes[i] === 45 || bytes[i] === 43)) i++
    while (i < end && bytes[i] >= 48 && bytes[i] <= 57) i++
    let text = ""
    for (let k = tokenStart; k < i; k++) text += String.fromCharCode(bytes[k])
    return [Number(text), i]
  }
  return [digits ? sign * (intPart + frac / scale) : NaN, i]
}

export function parseStlBytes(bytes: Uint8Array): WorkerModelData {
  if (bytes.length >= 84) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const count = view.getUint32(80, true)
    if (84 + count * 50 === bytes.length) {
      if (count > triangleLimit) throw new Error(tooManyTriangles)
      if (count === 0) throw new Error("The STL file has no triangles.")
      const positions = new Float32Array(count * 9)
      const [min, max] = emptyBounds()
      let write = 0
      for (let t = 0; t < count; t++) {
        // Skip the 12-byte stored normal; flatShading computes crisp face normals on the GPU.
        const base = 84 + t * 50 + 12
        for (let v = 0; v < 3; v++) {
          const offset = base + v * 12
          const x = view.getFloat32(offset, true)
          const y = view.getFloat32(offset + 4, true)
          const z = view.getFloat32(offset + 8, true)
          positions[write++] = x
          positions[write++] = y
          positions[write++] = z
          expandPoint(min, max, x, y, z)
        }
      }
      return {
        meshes: [{ positions, min, max }],
        instances: [{ mesh: 0 }],
        zUp: true,
        triangles: count,
        min,
        max,
        byteLength: positions.byteLength,
      }
    }
  }
  return parseAsciiStlBytes(bytes)
}

function parseAsciiStlBytes(bytes: Uint8Array): WorkerModelData {
  let positions = new Float32Array(16384 * 3)
  let write = 0
  const [min, max] = emptyBounds()
  const len = bytes.length
  let i = 0
  while (i < len) {
    while (i < len && isSpace(bytes[i])) i++
    const lineStart = i
    let lineEnd = i
    while (lineEnd < len && bytes[lineEnd] !== 10 && bytes[lineEnd] !== 13) lineEnd++
    // Match `vertex` followed by space/tab (case-insensitive on ASCII letters).
    if (
      lineEnd - lineStart > 7 &&
      (bytes[lineStart] | 32) === 118 &&
      (bytes[lineStart + 1] | 32) === 101 &&
      (bytes[lineStart + 2] | 32) === 114 &&
      (bytes[lineStart + 3] | 32) === 116 &&
      (bytes[lineStart + 4] | 32) === 101 &&
      (bytes[lineStart + 5] | 32) === 120 &&
      (bytes[lineStart + 6] === 32 || bytes[lineStart + 6] === 9)
    ) {
      const [x, p1] = readAsciiNumber(bytes, lineStart + 7, lineEnd)
      const [y, p2] = readAsciiNumber(bytes, p1, lineEnd)
      const [z] = readAsciiNumber(bytes, p2, lineEnd)
      if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
        if (write + 3 > positions.length) positions = growFloat32(positions, write + 3)
        positions[write++] = x
        positions[write++] = y
        positions[write++] = z
        expandPoint(min, max, x, y, z)
        if (write % 9 === 0 && write / 9 > triangleLimit) throw new Error(tooManyTriangles)
      }
    }
    i = lineEnd + 1
  }
  const triangles = Math.floor(write / 9)
  if (!triangles) throw new Error("The STL file has no triangles.")
  const trimmed = positions.slice(0, triangles * 9)
  return {
    meshes: [{ positions: trimmed, min, max }],
    instances: [{ mesh: 0 }],
    zUp: true,
    triangles,
    min,
    max,
    byteLength: trimmed.byteLength,
  }
}

export function parseObjBytes(bytes: Uint8Array): WorkerModelData {
  let positions = new Float32Array(16384 * 3)
  let vertexCount = 0
  let indices = new Uint32Array(16384 * 3)
  let indexWrite = 0
  const face: number[] = []
  const len = bytes.length
  let i = 0

  while (i < len) {
    while (i < len && isSpace(bytes[i])) i++
    if (i >= len) break
    const lineStart = i
    let lineEnd = i
    while (lineEnd < len && bytes[lineEnd] !== 10 && bytes[lineEnd] !== 13) lineEnd++
    const first = bytes[lineStart]
    const second = lineStart + 1 < lineEnd ? bytes[lineStart + 1] : 0
    if (first === 118 && (second === 32 || second === 9)) {
      const [x, p1] = readAsciiNumber(bytes, lineStart + 2, lineEnd)
      const [y, p2] = readAsciiNumber(bytes, p1, lineEnd)
      const [z] = readAsciiNumber(bytes, p2, lineEnd)
      if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
        const write = vertexCount * 3
        if (write + 3 > positions.length) positions = growFloat32(positions, write + 3)
        positions[write] = x
        positions[write + 1] = y
        positions[write + 2] = z
        vertexCount++
      }
    } else if (first === 102 && (second === 32 || second === 9)) {
      face.length = 0
      let p = lineStart + 2
      while (p < lineEnd) {
        while (p < lineEnd && (bytes[p] === 32 || bytes[p] === 9)) p++
        if (p >= lineEnd || bytes[p] === 35) break
        // Handle trailing backslash line continuation in OBJ faces.
        if (bytes[p] === 92 && p + 1 === lineEnd) {
          let next = lineEnd + 1
          if (next < len && bytes[lineEnd] === 13 && bytes[next] === 10) next++
          p = next
          lineEnd = next
          while (lineEnd < len && bytes[lineEnd] !== 10 && bytes[lineEnd] !== 13) lineEnd++
          continue
        }
        let neg = false
        if (bytes[p] === 45) { neg = true; p++ }
        let value = 0
        let hasDigits = false
        while (p < lineEnd && bytes[p] >= 48 && bytes[p] <= 57) {
          value = value * 10 + (bytes[p] - 48)
          hasDigits = true
          p++
        }
        while (p < lineEnd && bytes[p] !== 32 && bytes[p] !== 9 && bytes[p] !== 35) p++
        if (!hasDigits) continue
        const resolved = neg ? vertexCount - value : value - 1
        if (resolved >= 0 && resolved < vertexCount) face.push(resolved)
      }
      if (face.length >= 3) {
        const added = face.length - 2
        if (indexWrite / 3 + added > triangleLimit) throw new Error(tooManyTriangles)
        if (indexWrite + added * 3 > indices.length) indices = growUint32(indices, indexWrite + added * 3)
        const v0 = face[0]
        for (let k = 1; k < face.length - 1; k++) {
          indices[indexWrite++] = v0
          indices[indexWrite++] = face[k]
          indices[indexWrite++] = face[k + 1]
        }
      }
    }
    i = lineEnd + 1
  }

  const triangles = indexWrite / 3
  if (!triangles) throw new Error("The OBJ file has no faces to show.")
  const finalPositions = positions.slice(0, vertexCount * 3)
  const finalIndices = shrinkIndices(indices, indexWrite, vertexCount)
  const [min, max] = emptyBounds()
  for (let k = 0; k < finalIndices.length; k++) {
    const base = finalIndices[k] * 3
    expandPoint(min, max, finalPositions[base], finalPositions[base + 1], finalPositions[base + 2])
  }
  return {
    meshes: [{ positions: finalPositions, indices: finalIndices, min, max }],
    instances: [{ mesh: 0 }],
    zUp: false,
    triangles,
    min,
    max,
    byteLength: finalPositions.byteLength + finalIndices.byteLength,
  }
}

// Column-major 4x4 affine matrix multiplication.
function mulMat4(a: number[], b: number[]): number[] {
  const out = new Array<number>(16)
  for (let col = 0; col < 4; col++) {
    const c = col * 4
    const b0 = b[c], b1 = b[c + 1], b2 = b[c + 2], b3 = b[c + 3]
    out[c] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3
    out[c + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3
    out[c + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3
    out[c + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3
  }
  return out
}

// 3MF stores a row-vector affine matrix; Three.js uses column vectors.
function parse3mfTransform(value?: string): number[] | undefined {
  if (!value) return undefined
  const parts = value.trim().split(/\s+/).map(Number)
  if (parts.length !== 12 || !parts.every(Number.isFinite)) return undefined
  const [m00, m01, m02, m10, m11, m12, m20, m21, m22, m30, m31, m32] = parts
  if (
    m00 === 1 && m01 === 0 && m02 === 0 &&
    m10 === 0 && m11 === 1 && m12 === 0 &&
    m20 === 0 && m21 === 0 && m22 === 1 &&
    m30 === 0 && m31 === 0 && m32 === 0
  ) return undefined
  return [m00, m01, m02, 0, m10, m11, m12, 0, m20, m21, m22, 0, m30, m31, m32, 1]
}

function readTagAttr(attrs: string, name: string, namespaced = false): string | undefined {
  const pattern = namespaced
    ? new RegExp(`(?:^|\\s)[A-Za-z_][\\w.-]*:${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`)
    : new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`)
  const match = pattern.exec(attrs)
  return match ? (match[1] ?? match[2]) : undefined
}

// Zero-DOM streaming scanner for 3MF `.model` XML: avoids gigabyte DOM trees on large meshes.
type PartObject = { meshIndex?: number; triangles: number; components: { path: string; id: string; matrix?: number[] }[] }

function parse3mfModelXml(
  xml: string,
  partPath: string,
  meshes: WorkerMesh[],
  meshTrianglesRef: { count: number },
): { unit: LengthUnit; objects: Map<string, PartObject>; buildItems: { path: string; id: string; matrix?: number[] }[] } {
  let unit: LengthUnit = "millimeter"
  let sawModel = false
  const objects = new Map<string, PartObject>()
  const buildItems: { path: string; id: string; matrix?: number[] }[] = []

  let currentObjectId: string | undefined
  let currentObject: PartObject | undefined
  let inBuild = false
  let inVertices = false
  let inTriangles = false
  let positions = new Float32Array(0)
  let vertexCount = 0
  let indices = new Uint32Array(0)
  let triangleCount = 0
  let meshMin: [number, number, number] = [Infinity, Infinity, Infinity]
  let meshMax: [number, number, number] = [-Infinity, -Infinity, -Infinity]

  const len = xml.length
  let pos = 0

  while (pos < len) {
    const lt = xml.indexOf("<", pos)
    if (lt < 0) break
    const next = xml.charCodeAt(lt + 1)
    if (next === 33) {
      // Comment `<!-- ... -->` or CDATA / DOCTYPE
      if (xml.startsWith("<!--", lt)) {
        const end = xml.indexOf("-->", lt + 4)
        pos = end < 0 ? len : end + 3
        continue
      }
      if (xml.startsWith("<![CDATA[", lt)) {
        const end = xml.indexOf("]]>", lt + 9)
        pos = end < 0 ? len : end + 3
        continue
      }
      const end = xml.indexOf(">", lt + 2)
      pos = end < 0 ? len : end + 1
      continue
    }
    if (next === 63) {
      // Processing instruction `<? ... ?>`
      const end = xml.indexOf("?>", lt + 2)
      pos = end < 0 ? len : end + 2
      continue
    }
    const gt = xml.indexOf(">", lt + 1)
    if (gt < 0) throw new Error(`The 3MF part ${partPath} is not valid XML.`)
    pos = gt + 1

    const closing = next === 47
    let nameStart = closing ? lt + 2 : lt + 1
    let nameEnd = nameStart
    while (nameEnd < gt) {
      const c = xml.charCodeAt(nameEnd)
      if (c === 32 || c === 9 || c === 10 || c === 13 || c === 47) break
      nameEnd++
    }
    let localStart = nameStart
    for (let k = nameStart; k < nameEnd; k++) {
      if (xml.charCodeAt(k) === 58) { localStart = k + 1; break }
    }
    const localLen = nameEnd - localStart

    // Fast path for the two hot tags inside `<mesh>`: `<vertex>` and `<triangle>`.
    if (inVertices && !closing && localLen === 6 && xml.startsWith("vertex", localStart)) {
      let x = NaN, y = NaN, z = NaN
      let p = nameEnd
      while (p < gt) {
        const c = xml.charCodeAt(p)
        if (c === 120 || c === 121 || c === 122) {
          const prev = xml.charCodeAt(p - 1)
          if (prev === 32 || prev === 9 || prev === 10 || prev === 13) {
            let eq = p + 1
            while (eq < gt && (xml.charCodeAt(eq) === 32 || xml.charCodeAt(eq) === 9)) eq++
            if (xml.charCodeAt(eq) === 61) {
              let q = eq + 1
              while (q < gt && (xml.charCodeAt(q) === 32 || xml.charCodeAt(q) === 9)) q++
              const quote = xml.charCodeAt(q)
              if (quote === 34 || quote === 39) {
                const closeQuote = xml.indexOf(quote === 34 ? '"' : "'", q + 1)
                if (closeQuote > q && closeQuote < gt) {
                  const val = Number(xml.slice(q + 1, closeQuote))
                  if (c === 120) x = val
                  else if (c === 121) y = val
                  else z = val
                  p = closeQuote + 1
                  continue
                }
              }
            }
          }
        }
        p++
      }
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
        throw new Error(`3MF object ${currentObjectId ?? ""} has an invalid vertex.`)
      }
      const write = vertexCount * 3
      if (write + 3 > positions.length) positions = growFloat32(positions, write + 3)
      positions[write] = x
      positions[write + 1] = y
      positions[write + 2] = z
      expandPoint(meshMin, meshMax, x, y, z)
      vertexCount++
      continue
    }

    if (inTriangles && !closing && localLen === 8 && xml.startsWith("triangle", localStart)) {
      let v1 = -1, v2 = -1, v3 = -1
      let p = nameEnd
      while (p < gt) {
        if (xml.charCodeAt(p) === 118) {
          const prev = xml.charCodeAt(p - 1)
          const idxChar = xml.charCodeAt(p + 1)
          if ((prev === 32 || prev === 9 || prev === 10 || prev === 13) && (idxChar === 49 || idxChar === 50 || idxChar === 51)) {
            let eq = p + 2
            while (eq < gt && (xml.charCodeAt(eq) === 32 || xml.charCodeAt(eq) === 9)) eq++
            if (xml.charCodeAt(eq) === 61) {
              let q = eq + 1
              while (q < gt && (xml.charCodeAt(q) === 32 || xml.charCodeAt(q) === 9)) q++
              const quote = xml.charCodeAt(q)
              if (quote === 34 || quote === 39) {
                let k = q + 1
                let num = 0
                let digits = 0
                while (k < gt && xml.charCodeAt(k) !== quote) {
                  const d = xml.charCodeAt(k) - 48
                  if (d < 0 || d > 9) { digits = -1; break }
                  num = num * 10 + d
                  digits++
                  k++
                }
                if (digits > 0 && xml.charCodeAt(k) === quote) {
                  if (idxChar === 49) v1 = num
                  else if (idxChar === 50) v2 = num
                  else v3 = num
                  p = k + 1
                  continue
                }
              }
            }
          }
        }
        p++
      }
      if (v1 < 0 || v1 >= vertexCount || v2 < 0 || v2 >= vertexCount || v3 < 0 || v3 >= vertexCount) {
        throw new Error(`3MF object ${currentObjectId ?? ""} has an invalid triangle.`)
      }
      meshTrianglesRef.count++
      if (meshTrianglesRef.count > triangleLimit) throw new Error(tooManyTriangles)
      const write = triangleCount * 3
      if (write + 3 > indices.length) indices = growUint32(indices, write + 3)
      indices[write] = v1
      indices[write + 1] = v2
      indices[write + 2] = v3
      triangleCount++
      continue
    }

    const local = xml.slice(localStart, nameEnd)
    const selfClosing = !closing && xml.charCodeAt(gt - 1) === 47
    if (closing) {
      if (local === "vertices") inVertices = false
      else if (local === "triangles") inTriangles = false
      else if (local === "mesh" && currentObject) {
        if (triangleCount > 0 && vertexCount > 0) {
          currentObject.meshIndex = meshes.length
          currentObject.triangles = triangleCount
          meshes.push({
            positions: positions.slice(0, vertexCount * 3),
            indices: shrinkIndices(indices, triangleCount * 3, vertexCount),
            min: meshMin,
            max: meshMax,
          })
        }
        positions = new Float32Array(0)
        indices = new Uint32Array(0)
        vertexCount = 0
        triangleCount = 0
      } else if (local === "object") {
        currentObjectId = undefined
        currentObject = undefined
      } else if (local === "build") {
        inBuild = false
      }
      continue
    }

    if (local === "model") {
      sawModel = true
      const declaredUnit = readTagAttr(xml.slice(nameEnd, gt), "unit")
      if (declaredUnit) {
        if (!validUnits.has(declaredUnit as LengthUnit)) throw new Error(`The 3MF unit "${declaredUnit}" is not supported.`)
        unit = declaredUnit as LengthUnit
      }
    } else if (local === "object") {
      const id = readTagAttr(xml.slice(nameEnd, gt), "id")
      if (id && !selfClosing) {
        currentObjectId = id
        currentObject = { triangles: 0, components: [] }
        objects.set(id, currentObject)
      }
    } else if (local === "mesh" && currentObject && !selfClosing) {
      positions = new Float32Array(4096 * 3)
      indices = new Uint32Array(4096 * 3)
      vertexCount = 0
      triangleCount = 0
      ;[meshMin, meshMax] = emptyBounds()
    } else if (local === "vertices" && currentObject && !selfClosing) {
      inVertices = true
    } else if (local === "triangles" && currentObject && !selfClosing) {
      inTriangles = true
    } else if (local === "component" && currentObject) {
      const attrs = xml.slice(nameEnd, gt)
      const id = readTagAttr(attrs, "objectid") ?? ""
      const targetPath = readTagAttr(attrs, "path", true)?.replace(/^\//, "") ?? partPath
      currentObject.components.push({ path: targetPath, id, matrix: parse3mfTransform(readTagAttr(attrs, "transform")) })
    } else if (local === "build" && !selfClosing) {
      inBuild = true
    } else if (local === "item" && inBuild) {
      const attrs = xml.slice(nameEnd, gt)
      const id = readTagAttr(attrs, "objectid") ?? ""
      const targetPath = readTagAttr(attrs, "path", true)?.replace(/^\//, "") ?? partPath
      buildItems.push({ path: targetPath, id, matrix: parse3mfTransform(readTagAttr(attrs, "transform")) })
    }
  }

  if (!sawModel) throw new Error(`The 3MF part ${partPath} is not valid XML.`)
  return { unit, objects, buildItems }
}

export function parse3mfBytes(bytes: Uint8Array): WorkerModelData {
  let declared = 0
  // fflate inflates each entry into a buffer of its declared size, so this bounds decompressed XML.
  const files = unzipSync(bytes, {
    filter: ({ name, originalSize }) => {
      if (!/\.model$/i.test(name) && name.toLowerCase() !== "_rels/.rels") return false
      declared += originalSize
      if (declared > modelXmlLimit) throw new Error("The 3MF model data exceeds the 192 MB preview limit.")
      return true
    },
  })
  const byLower = new Map<string, Uint8Array>()
  for (const [name, data] of Object.entries(files)) byLower.set(name.replace(/^\//, "").toLowerCase(), data)

  const decoder = new TextDecoder()
  const readText = (name: string) => {
    const key = name.replace(/^\//, "").toLowerCase()
    const data = byLower.get(key)
    if (!data) throw new Error(`The 3MF archive is missing ${name}.`)
    return decoder.decode(data)
  }

  let rootPath = "3D/3dmodel.model"
  if (byLower.has("_rels/.rels")) {
    const rels = readText("_rels/.rels")
    const tagRe = /<(?:[A-Za-z_][\w.-]*:)?Relationship\b([^>]*)>/g
    let match: RegExpExecArray | null
    while ((match = tagRe.exec(rels))) {
      const attrs = match[1]
      if (readTagAttr(attrs, "Type")?.endsWith("/3dmodel")) {
        const target = readTagAttr(attrs, "Target")
        if (target) { rootPath = target.replace(/^\//, ""); break }
      }
    }
  }

  const meshes: WorkerMesh[] = []
  const meshTrianglesRef = { count: 0 }
  const parts = new Map<string, ReturnType<typeof parse3mfModelXml>>()
  const loadPart = (path: string) => {
    const normalized = path.replace(/^\//, "")
    const key = normalized.toLowerCase()
    let parsed = parts.get(key)
    if (!parsed) {
      parsed = parse3mfModelXml(readText(normalized), normalized, meshes, meshTrianglesRef)
      parts.set(key, parsed)
    }
    return parsed
  }

  const root = loadPart(rootPath)
  const instances: WorkerInstance[] = []
  let totalTriangles = 0
  const [min, max] = emptyBounds()

  const visit = (path: string, id: string, parentMatrix: number[] | undefined, depth: number) => {
    const object = loadPart(path).objects.get(id)
    if (!object || depth > 32) throw new Error(`The 3MF build references missing or cyclic object ${id}.`)
    if (object.meshIndex !== undefined) {
      totalTriangles += object.triangles
      if (totalTriangles > triangleLimit) throw new Error(tooManyTriangles)
      instances.push({ mesh: object.meshIndex, matrix: parentMatrix })
      const mesh = meshes[object.meshIndex]
      if (parentMatrix) expandTransformed(min, max, mesh.positions, parentMatrix)
      else {
        expandPoint(min, max, mesh.min[0], mesh.min[1], mesh.min[2])
        expandPoint(min, max, mesh.max[0], mesh.max[1], mesh.max[2])
      }
    }
    for (const component of object.components) {
      const combined = parentMatrix && component.matrix ? mulMat4(parentMatrix, component.matrix) : (parentMatrix ?? component.matrix)
      visit(component.path, component.id, combined, depth + 1)
    }
  }

  for (const item of root.buildItems) visit(item.path, item.id, item.matrix, 0)
  if (!instances.length) throw new Error("The 3MF build has no items to show.")

  let byteLength = 0
  for (const mesh of meshes) byteLength += mesh.positions.byteLength + (mesh.indices?.byteLength ?? 0)
  return { meshes, instances, unit: root.unit, zUp: true, triangles: totalTriangles, min, max, byteLength }
}

type WorkerScope = {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null
  postMessage(message: WorkerResponse, transfer?: Transferable[]): void
}

if (typeof self !== "undefined" && "postMessage" in self) {
  const scope = self as unknown as WorkerScope
  scope.onmessage = (event: MessageEvent<WorkerRequest>) => {
    const { id, extension, raw } = event.data
    try {
      const bytes = toBytes(raw)
      const data = extension === "stl" ? parseStlBytes(bytes)
        : extension === "3mf" ? parse3mfBytes(bytes)
        : parseObjBytes(bytes)
      const transfer: Transferable[] = []
      for (const mesh of data.meshes) {
        transfer.push(mesh.positions.buffer)
        if (mesh.indices) transfer.push(mesh.indices.buffer)
      }
      scope.postMessage({ id, data }, transfer)
    } catch (error) {
      scope.postMessage({ id, error: error instanceof Error ? error.message : String(error) })
    }
  }
}
