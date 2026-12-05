import {
  BufferAttribute,
  BufferGeometry,
  Float32BufferAttribute,
  InterleavedBufferAttribute,
  Uint16BufferAttribute,
  Uint32BufferAttribute,
} from "three";

export interface DecimateCancelToken {
  cancelled: boolean;
}

export interface DecimateOptions {
  /** Target triangle retention ratio in (0, 1). Default 0.25. */
  ratio: number;
  /** Minimum triangles a mesh must have before decimation applies. Default 250. */
  minTriangles?: number;
  /** Optional cancellation token checked across async yield slices. */
  signal?: DecimateCancelToken;
}

export interface DecimateMeshProgress {
  originalTriangles: number;
  activeTriangles: number;
}

const MAX_GRID_BITS = 10;
const MAX_GRID_RES = (1 << MAX_GRID_BITS) - 1; // 1023 -> 30-bit spatial key fits in non-negative int32
const UV_BINS = 48;
const YIELD_BATCH = 120_000;

const nextTick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function nextPow2(n: number): number {
  let p = 1;
  while (p < n) p <<= 1;
  return p;
}

/** Open-addressed 1-key Int32 -> Int32 hash table (keys must be >= 0). */
class IntHashMap {
  private keys: Int32Array;
  private vals: Int32Array;
  private mask: number;
  size = 0;

  constructor(expectedEntries: number) {
    const cap = Math.max(64, nextPow2(Math.ceil(expectedEntries * 1.75)));
    this.keys = new Int32Array(cap).fill(-1);
    this.vals = new Int32Array(cap);
    this.mask = cap - 1;
  }

  private grow() {
    const oldKeys = this.keys;
    const oldVals = this.vals;
    const newCap = oldKeys.length << 1;
    this.keys = new Int32Array(newCap).fill(-1);
    this.vals = new Int32Array(newCap);
    this.mask = newCap - 1;
    for (let i = 0; i < oldKeys.length; i++) {
      const k = oldKeys[i];
      if (k !== -1) {
        let slot = (Math.imul(k, 0x9e3779b1) >>> 0) & this.mask;
        while (this.keys[slot] !== -1) slot = (slot + 1) & this.mask;
        this.keys[slot] = k;
        this.vals[slot] = oldVals[i];
      }
    }
  }

  getOrInsert(key: number, nextVal: number): { value: number; inserted: boolean } {
    if ((this.size + 1) * 10 >= this.keys.length * 7) this.grow();
    let slot = (Math.imul(key, 0x9e3779b1) >>> 0) & this.mask;
    while (true) {
      const existing = this.keys[slot];
      if (existing === key) return { value: this.vals[slot], inserted: false };
      if (existing === -1) {
        this.keys[slot] = key;
        this.vals[slot] = nextVal;
        this.size++;
        return { value: nextVal, inserted: true };
      }
      slot = (slot + 1) & this.mask;
    }
  }
}

/** Open-addressed 2-key (Int32, Int32) -> Int32 hash table (keyA >= 0). */
class PairHashMap {
  private keyA: Int32Array;
  private keyB: Int32Array;
  private vals: Int32Array;
  private mask: number;
  size = 0;

  constructor(expectedEntries: number) {
    const cap = Math.max(64, nextPow2(Math.ceil(expectedEntries * 1.75)));
    this.keyA = new Int32Array(cap).fill(-1);
    this.keyB = new Int32Array(cap);
    this.vals = new Int32Array(cap);
    this.mask = cap - 1;
  }

  private grow() {
    const oldA = this.keyA;
    const oldB = this.keyB;
    const oldVals = this.vals;
    const newCap = oldA.length << 1;
    this.keyA = new Int32Array(newCap).fill(-1);
    this.keyB = new Int32Array(newCap);
    this.vals = new Int32Array(newCap);
    this.mask = newCap - 1;
    for (let i = 0; i < oldA.length; i++) {
      const a = oldA[i];
      if (a !== -1) {
        const b = oldB[i];
        let slot = ((Math.imul(a, 0x9e3779b1) ^ Math.imul(b, 0x85ebca6b)) >>> 0) & this.mask;
        while (this.keyA[slot] !== -1) slot = (slot + 1) & this.mask;
        this.keyA[slot] = a;
        this.keyB[slot] = b;
        this.vals[slot] = oldVals[i];
      }
    }
  }

  getOrInsert(a: number, b: number, nextVal: number): { value: number; inserted: boolean } {
    if ((this.size + 1) * 10 >= this.keyA.length * 7) this.grow();
    let slot = ((Math.imul(a, 0x9e3779b1) ^ Math.imul(b, 0x85ebca6b)) >>> 0) & this.mask;
    while (true) {
      const ea = this.keyA[slot];
      if (ea === a && this.keyB[slot] === b) return { value: this.vals[slot], inserted: false };
      if (ea === -1) {
        this.keyA[slot] = a;
        this.keyB[slot] = b;
        this.vals[slot] = nextVal;
        this.size++;
        return { value: nextVal, inserted: true };
      }
      slot = (slot + 1) & this.mask;
    }
  }
}

/** Open-addressed 3-key oriented triangle dedup set (all vertex/cell ids >= 0). */
class TriSet {
  private aArr: Int32Array;
  private bArr: Int32Array;
  private cArr: Int32Array;
  private mask: number;
  size = 0;

  constructor(expectedTris: number) {
    const cap = Math.max(64, nextPow2(Math.ceil(expectedTris * 1.7)));
    this.aArr = new Int32Array(cap).fill(-1);
    this.bArr = new Int32Array(cap);
    this.cArr = new Int32Array(cap);
    this.mask = cap - 1;
  }

  private grow() {
    const oldA = this.aArr;
    const oldB = this.bArr;
    const oldC = this.cArr;
    const newCap = oldA.length << 1;
    this.aArr = new Int32Array(newCap).fill(-1);
    this.bArr = new Int32Array(newCap);
    this.cArr = new Int32Array(newCap);
    this.mask = newCap - 1;
    for (let i = 0; i < oldA.length; i++) {
      const a = oldA[i];
      if (a !== -1) {
        const b = oldB[i];
        const c = oldC[i];
        let slot = ((Math.imul(a, 73856093) ^ Math.imul(b, 19349663) ^ Math.imul(c, 83492791)) >>> 0) & this.mask;
        while (this.aArr[slot] !== -1) slot = (slot + 1) & this.mask;
        this.aArr[slot] = a;
        this.bArr[slot] = b;
        this.cArr[slot] = c;
      }
    }
  }

  /** Inserts canonical cyclic rotation of (a, b, c) preserving winding order. Returns true if new. */
  insertOriented(sa: number, sb: number, sc: number): boolean {
    let a = sa;
    let b = sb;
    let c = sc;
    if (sb < sa && sb <= sc) {
      a = sb;
      b = sc;
      c = sa;
    } else if (sc < sa && sc < sb) {
      a = sc;
      b = sa;
      c = sb;
    }
    if ((this.size + 1) * 10 >= this.aArr.length * 7) this.grow();
    let slot = ((Math.imul(a, 73856093) ^ Math.imul(b, 19349663) ^ Math.imul(c, 83492791)) >>> 0) & this.mask;
    while (true) {
      const ea = this.aArr[slot];
      if (ea === -1) {
        this.aArr[slot] = a;
        this.bArr[slot] = b;
        this.cArr[slot] = c;
        this.size++;
        return true;
      }
      if (ea === a && this.bArr[slot] === b && this.cArr[slot] === c) return false;
      slot = (slot + 1) & this.mask;
    }
  }
}

function quantizeCell(
  x: number,
  y: number,
  z: number,
  minX: number,
  minY: number,
  minZ: number,
  invCell: number,
  maxCoord: number
): number {
  let ix = ((x - minX) * invCell) | 0;
  let iy = ((y - minY) * invCell) | 0;
  let iz = ((z - minZ) * invCell) | 0;
  if (ix < 0) ix = 0;
  else if (ix > maxCoord) ix = maxCoord;
  if (iy < 0) iy = 0;
  else if (iy > maxCoord) iy = maxCoord;
  if (iz < 0) iz = 0;
  else if (iz > maxCoord) iz = maxCoord;
  return (ix << 20) | (iy << 10) | iz;
}

function packUv(u: number, v: number): number {
  const iu = Math.max(-32768, Math.min(32767, Math.round(u * UV_BINS)));
  const iv = Math.max(-32768, Math.min(32767, Math.round(v * UV_BINS)));
  return ((iu & 0xffff) << 16) | (iv & 0xffff);
}

/**
 * Estimates surviving triangle ratio for a candidate grid resolution using
 * contiguous triangle slices (zero heap allocation, sub-millisecond).
 */
function estimateSurvivalRatio(
  pos: BufferAttribute | InterleavedBufferAttribute,
  index: BufferAttribute | null,
  triCount: number,
  minX: number,
  minY: number,
  minZ: number,
  maxExtent: number,
  gridRes: number
): number {
  const maxCoord = Math.min(MAX_GRID_RES, gridRes);
  const invCell = gridRes / maxExtent;

  // Sample up to ~36,000 triangles across contiguous blocks to preserve locality.
  const maxSample = 36_000;
  let sampled = 0;
  let survived = 0;

  if (triCount <= maxSample) {
    for (let t = 0; t < triCount; t++) {
      const base = t * 3;
      const ia = index ? index.getX(base) : base;
      const ib = index ? index.getX(base + 1) : base + 1;
      const ic = index ? index.getX(base + 2) : base + 2;
      const ca = quantizeCell(pos.getX(ia), pos.getY(ia), pos.getZ(ia), minX, minY, minZ, invCell, maxCoord);
      const cb = quantizeCell(pos.getX(ib), pos.getY(ib), pos.getZ(ib), minX, minY, minZ, invCell, maxCoord);
      if (ca === cb) continue;
      const cc = quantizeCell(pos.getX(ic), pos.getY(ic), pos.getZ(ic), minX, minY, minZ, invCell, maxCoord);
      if (cb !== cc && ca !== cc) survived++;
    }
    sampled = triCount;
  } else {
    const blocks = 8;
    const perBlock = Math.floor(maxSample / blocks);
    const stride = Math.floor(triCount / blocks);
    for (let b = 0; b < blocks; b++) {
      const start = b * stride;
      const end = Math.min(triCount, start + perBlock);
      for (let t = start; t < end; t++) {
        const base = t * 3;
        const ia = index ? index.getX(base) : base;
        const ib = index ? index.getX(base + 1) : base + 1;
        const ic = index ? index.getX(base + 2) : base + 2;
        const ca = quantizeCell(pos.getX(ia), pos.getY(ia), pos.getZ(ia), minX, minY, minZ, invCell, maxCoord);
        const cb = quantizeCell(pos.getX(ib), pos.getY(ib), pos.getZ(ib), minX, minY, minZ, invCell, maxCoord);
        sampled++;
        if (ca === cb) continue;
        const cc = quantizeCell(pos.getX(ic), pos.getY(ic), pos.getZ(ic), minX, minY, minZ, invCell, maxCoord);
        if (cb !== cc && ca !== cc) survived++;
      }
    }
  }
  return sampled > 0 ? survived / sampled : 1;
}

function chooseGridResolution(
  pos: BufferAttribute | InterleavedBufferAttribute,
  index: BufferAttribute | null,
  triCount: number,
  minX: number,
  minY: number,
  minZ: number,
  maxExtent: number,
  targetRatio: number
): number {
  let lo = 4;
  let hi = MAX_GRID_RES;
  let bestRes = Math.min(MAX_GRID_RES, Math.max(8, Math.round(Math.sqrt(triCount * targetRatio))));
  let bestDiff = Infinity;

  for (let iter = 0; iter < 9 && lo <= hi; iter++) {
    const mid = (lo + hi) >> 1;
    const est = estimateSurvivalRatio(pos, index, triCount, minX, minY, minZ, maxExtent, mid);
    const diff = Math.abs(est - targetRatio);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestRes = mid;
    }
    if (est < targetRatio) lo = mid + 1;
    else hi = mid - 1;
  }
  return Math.max(4, Math.min(MAX_GRID_RES, bestRes));
}

function isFloatLikeAttribute(attr: BufferAttribute | InterleavedBufferAttribute): boolean {
  const arr = attr.array;
  return arr instanceof Float32Array || arr instanceof Float64Array || attr.normalized;
}

/**
 * Decimates a BufferGeometry using UV-seam-safe spatial vertex clustering.
 * Keeps UVs watertight across seams (all UV buckets in a spatial cell share the
 * cell's 3D centroid), preserves multi-material groups, skinning weights/indices,
 * morph attributes, normals, vertex colors, and tangents.
 *
 * Returns `null` when the geometry is too small, ratio >= 0.98, or cancelled.
 */
export async function decimateBufferGeometry(
  origGeo: BufferGeometry,
  options: DecimateOptions
): Promise<BufferGeometry | null> {
  const ratio = Math.max(0.03, Math.min(0.99, options.ratio));
  const minTriangles = options.minTriangles ?? 250;
  const signal = options.signal;

  if (ratio >= 0.98) return null;
  const posAttr = origGeo.getAttribute("position") as BufferAttribute | InterleavedBufferAttribute | undefined;
  if (!posAttr || posAttr.count < 3) return null;

  const indexAttr = origGeo.getIndex();
  const vertCount = posAttr.count;
  const totalIndices = indexAttr ? indexAttr.count : vertCount;
  const triCount = Math.floor(totalIndices / 3);
  if (triCount <= minTriangles) return null;

  // Compute bounding box without mutating original geometry.
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;

  if (origGeo.boundingBox) {
    minX = origGeo.boundingBox.min.x;
    minY = origGeo.boundingBox.min.y;
    minZ = origGeo.boundingBox.min.z;
    maxX = origGeo.boundingBox.max.x;
    maxY = origGeo.boundingBox.max.y;
    maxZ = origGeo.boundingBox.max.z;
  } else {
    for (let i = 0; i < vertCount; i++) {
      const x = posAttr.getX(i);
      const y = posAttr.getY(i);
      const z = posAttr.getZ(i);
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (z < minZ) minZ = z;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      if (z > maxZ) maxZ = z;
      if (i > 0 && i % YIELD_BATCH === 0) {
        await nextTick();
        if (signal?.cancelled) return null;
      }
    }
  }

  const dx = maxX - minX;
  const dy = maxY - minY;
  const dz = maxZ - minZ;
  const maxExtent = Math.max(dx, dy, dz);
  if (!Number.isFinite(maxExtent) || maxExtent <= 1e-8) return null;

  const gridRes = chooseGridResolution(posAttr, indexAttr, triCount, minX, minY, minZ, maxExtent, ratio);
  const maxCoord = Math.min(MAX_GRID_RES, gridRes);
  const invCell = gridRes / maxExtent;

  if (signal?.cancelled) return null;

  // Pass 1: cluster every original vertex into a 3D spatial cell and accumulate centroid.
  const vertSpatialId = new Int32Array(vertCount);
  const expectedCells = Math.max(64, Math.min(vertCount, Math.ceil(triCount * ratio * 0.75)));
  const spatialMap = new IntHashMap(expectedCells);
  let capCells = Math.max(128, expectedCells);
  let sumX = new Float64Array(capCells);
  let sumY = new Float64Array(capCells);
  let sumZ = new Float64Array(capCells);
  let cellCount = new Uint32Array(capCells);
  let numCells = 0;

  for (let i = 0; i < vertCount; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    const key = quantizeCell(x, y, z, minX, minY, minZ, invCell, maxCoord);
    const res = spatialMap.getOrInsert(key, numCells);
    const sid = res.value;
    if (res.inserted) {
      if (numCells >= capCells) {
        const nextCap = capCells << 1;
        const nx = new Float64Array(nextCap);
        const ny = new Float64Array(nextCap);
        const nz = new Float64Array(nextCap);
        const nc = new Uint32Array(nextCap);
        nx.set(sumX);
        ny.set(sumY);
        nz.set(sumZ);
        nc.set(cellCount);
        sumX = nx;
        sumY = ny;
        sumZ = nz;
        cellCount = nc;
        capCells = nextCap;
      }
      numCells++;
    }
    vertSpatialId[i] = sid;
    sumX[sid] += x;
    sumY[sid] += y;
    sumZ[sid] += z;
    cellCount[sid]++;

    if (i > 0 && i % YIELD_BATCH === 0) {
      await nextTick();
      if (signal?.cancelled) return null;
    }
  }

  const centroidXYZ = new Float32Array(numCells * 3);
  for (let s = 0; s < numCells; s++) {
    const inv = 1 / Math.max(1, cellCount[s]);
    const o = s * 3;
    centroidXYZ[o] = sumX[s] * inv;
    centroidXYZ[o + 1] = sumY[s] * inv;
    centroidXYZ[o + 2] = sumZ[s] * inv;
  }

  // Pass 2: walk triangles (grouped by material group) and emit clustered output triangles.
  const uvAttr = (origGeo.getAttribute("uv") || origGeo.getAttribute("uv1")) as
    | BufferAttribute
    | InterleavedBufferAttribute
    | undefined;
  const groups =
    origGeo.groups.length > 0
      ? origGeo.groups
      : [{ start: 0, count: triCount * 3, materialIndex: 0 }];

  const outIndicesBuf = new Int32Array(triCount * 3);
  let outIndexLen = 0;
  const newGroups: { start: number; count: number; materialIndex?: number }[] = [];

  const vertMapped = new Int32Array(vertCount).fill(-1);
  const uvBucketMap = uvAttr ? new PairHashMap(Math.ceil(numCells * 1.2)) : null;
  const spatialOutMap = uvAttr ? null : new Int32Array(numCells).fill(-1);

  let outVertCount = 0;
  let outCap = Math.max(128, numCells);
  let outToSpatial = new Int32Array(outCap);
  let outRepVert = new Int32Array(outCap);

  const assignOutVertex = (origVert: number, sid: number): number => {
    let outId: number;
    let inserted = false;
    if (uvAttr && uvBucketMap) {
      const uvKey = packUv(uvAttr.getX(origVert), uvAttr.getY(origVert));
      const res = uvBucketMap.getOrInsert(sid, uvKey, outVertCount);
      outId = res.value;
      inserted = res.inserted;
    } else {
      let existing = spatialOutMap![sid];
      if (existing === -1) {
        existing = outVertCount;
        spatialOutMap![sid] = existing;
        inserted = true;
      }
      outId = existing;
    }
    if (inserted) {
      if (outVertCount >= outCap) {
        const nextCap = outCap << 1;
        const ns = new Int32Array(nextCap);
        const nr = new Int32Array(nextCap);
        ns.set(outToSpatial);
        nr.set(outRepVert);
        outToSpatial = ns;
        outRepVert = nr;
        outCap = nextCap;
      }
      outToSpatial[outVertCount] = sid;
      outRepVert[outVertCount] = origVert;
      outVertCount++;
    }
    vertMapped[origVert] = outId;
    return outId;
  };

  const triDedup = new TriSet(Math.max(64, Math.ceil(triCount * ratio * 1.1)));
  let processedTris = 0;

  for (const grp of groups) {
    const startIdx = grp.start;
    const endIdx = Math.min(triCount * 3, grp.start + grp.count);
    const outGroupStart = outIndexLen;

    for (let base = startIdx; base + 2 < endIdx; base += 3) {
      const ia = indexAttr ? indexAttr.getX(base) : base;
      const ib = indexAttr ? indexAttr.getX(base + 1) : base + 1;
      const ic = indexAttr ? indexAttr.getX(base + 2) : base + 2;

      const sa = vertSpatialId[ia];
      const sb = vertSpatialId[ib];
      if (sa !== sb) {
        const sc = vertSpatialId[ic];
        if (sb !== sc && sa !== sc) {
          const oa = assignOutVertex(ia, sa);
          const ob = assignOutVertex(ib, sb);
          const oc = assignOutVertex(ic, sc);
          if (oa !== ob && ob !== oc && oa !== oc && triDedup.insertOriented(oa, ob, oc)) {
            outIndicesBuf[outIndexLen++] = oa;
            outIndicesBuf[outIndexLen++] = ob;
            outIndicesBuf[outIndexLen++] = oc;
          }
        }
      }

      processedTris++;
      if (processedTris % YIELD_BATCH === 0) {
        await nextTick();
        if (signal?.cancelled) return null;
      }
    }

    const outGroupCount = outIndexLen - outGroupStart;
    if (outGroupCount > 0 && origGeo.groups.length > 0) {
      newGroups.push({ start: outGroupStart, count: outGroupCount, materialIndex: grp.materialIndex });
    }
  }

  // Fallback guard: never produce an empty mesh or one without meaningful reduction.
  if (outIndexLen < 3 || outVertCount < 3 || outIndexLen / 3 >= triCount * 0.96) {
    return null;
  }

  // Also mark remaining original vertices that belong to active spatial cells if unmapped,
  // so float attribute averaging uses full cluster samples without shifting seam UVs.
  if (!uvAttr) {
    for (let i = 0; i < vertCount; i++) {
      if (vertMapped[i] === -1) {
        const sid = vertSpatialId[i];
        const outId = spatialOutMap![sid];
        if (outId !== -1) vertMapped[i] = outId;
      }
    }
  }

  // Pass 3: build output BufferGeometry attributes.
  const outGeo = new BufferGeometry();
  const outPositions = new Float32Array(outVertCount * 3);
  for (let k = 0; k < outVertCount; k++) {
    const so = outToSpatial[k] * 3;
    const ko = k * 3;
    outPositions[ko] = centroidXYZ[so];
    outPositions[ko + 1] = centroidXYZ[so + 1];
    outPositions[ko + 2] = centroidXYZ[so + 2];
  }
  outGeo.setAttribute("position", new Float32BufferAttribute(outPositions, 3));

  const sampleCounts = new Uint32Array(outVertCount);
  for (let i = 0; i < vertCount; i++) {
    const outId = vertMapped[i];
    if (outId >= 0) sampleCounts[outId]++;
  }

  for (const attrName of Object.keys(origGeo.attributes)) {
    if (attrName === "position") continue;
    const attr = origGeo.attributes[attrName] as BufferAttribute | InterleavedBufferAttribute;
    const itemSize = attr.itemSize;

    // Discrete integer attributes (e.g. skinIndex) or skinWeight paired with skinIndex must come
    // directly from the representative vertex so bone weights remain consistent and normalized.
    if (attrName === "skinIndex" || attrName === "skinWeight" || !isFloatLikeAttribute(attr)) {
      const ArrayCtor = attr.array.constructor as { new (len: number): any };
      const dst = new ArrayCtor(outVertCount * itemSize);
      for (let k = 0; k < outVertCount; k++) {
        const rep = outRepVert[k];
        const dstBase = k * itemSize;
        if (itemSize >= 1) dst[dstBase] = attr.getX(rep);
        if (itemSize >= 2) dst[dstBase + 1] = attr.getY(rep);
        if (itemSize >= 3) dst[dstBase + 2] = attr.getZ(rep);
        if (itemSize >= 4) dst[dstBase + 3] = attr.getW(rep);
      }
      outGeo.setAttribute(attrName, new BufferAttribute(dst, itemSize, attr.normalized));
      continue;
    }

    const accum = new Float32Array(outVertCount * itemSize);
    for (let i = 0; i < vertCount; i++) {
      const outId = vertMapped[i];
      if (outId < 0) continue;
      const dstBase = outId * itemSize;
      if (itemSize >= 1) accum[dstBase] += attr.getX(i);
      if (itemSize >= 2) accum[dstBase + 1] += attr.getY(i);
      if (itemSize >= 3) accum[dstBase + 2] += attr.getZ(i);
      if (itemSize >= 4) accum[dstBase + 3] += attr.getW(i);
    }

    const isNormal = attrName === "normal";
    const isTangent = attrName === "tangent";
    for (let k = 0; k < outVertCount; k++) {
      const cnt = sampleCounts[k];
      if (cnt === 0) continue;
      const inv = 1 / cnt;
      const base = k * itemSize;
      for (let c = 0; c < itemSize; c++) accum[base + c] *= inv;
      if ((isNormal || isTangent) && itemSize >= 3) {
        const nx = accum[base];
        const ny = accum[base + 1];
        const nz = accum[base + 2];
        const len = Math.hypot(nx, ny, nz);
        if (len > 1e-8) {
          accum[base] = nx / len;
          accum[base + 1] = ny / len;
          accum[base + 2] = nz / len;
        } else {
          const rep = outRepVert[k];
          accum[base] = attr.getX(rep);
          accum[base + 1] = attr.getY(rep);
          accum[base + 2] = attr.getZ(rep);
        }
        if (isTangent && itemSize === 4) {
          accum[base + 3] = attr.getW(outRepVert[k]);
        }
      }
    }
    outGeo.setAttribute(attrName, new Float32BufferAttribute(accum, itemSize, attr.normalized));
  }

  // Remap morphAttributes (blendshapes) cleanly if present.
  for (const morphName of Object.keys(origGeo.morphAttributes)) {
    const srcTargets = origGeo.morphAttributes[morphName];
    if (!srcTargets?.length) continue;
    outGeo.morphAttributes[morphName] = srcTargets.map((srcAttr) => {
      const itemSize = srcAttr.itemSize;
      const accum = new Float32Array(outVertCount * itemSize);
      for (let i = 0; i < vertCount; i++) {
        const outId = vertMapped[i];
        if (outId < 0) continue;
        const dstBase = outId * itemSize;
        if (itemSize >= 1) accum[dstBase] += srcAttr.getX(i);
        if (itemSize >= 2) accum[dstBase + 1] += srcAttr.getY(i);
        if (itemSize >= 3) accum[dstBase + 2] += srcAttr.getZ(i);
        if (itemSize >= 4) accum[dstBase + 3] += srcAttr.getW(i);
      }
      for (let k = 0; k < outVertCount; k++) {
        const cnt = sampleCounts[k];
        if (cnt <= 1) continue;
        const inv = 1 / cnt;
        const base = k * itemSize;
        for (let c = 0; c < itemSize; c++) accum[base + c] *= inv;
      }
      return new Float32BufferAttribute(accum, itemSize);
    });
  }
  outGeo.morphTargetsRelative = origGeo.morphTargetsRelative;

  const trimmedIndices =
    outVertCount <= 65535
      ? new Uint16Array(outIndicesBuf.subarray(0, outIndexLen))
      : new Uint32Array(outIndicesBuf.subarray(0, outIndexLen));

  outGeo.setIndex(
    outVertCount <= 65535
      ? new Uint16BufferAttribute(trimmedIndices as Uint16Array, 1)
      : new Uint32BufferAttribute(trimmedIndices as Uint32Array, 1)
  );

  for (const grp of newGroups) {
    outGeo.addGroup(grp.start, grp.count, grp.materialIndex);
  }

  if (origGeo.boundingBox) outGeo.boundingBox = origGeo.boundingBox.clone();
  else outGeo.computeBoundingBox();
  if (origGeo.boundingSphere) outGeo.boundingSphere = origGeo.boundingSphere.clone();
  else outGeo.computeBoundingSphere();

  return outGeo;
}
