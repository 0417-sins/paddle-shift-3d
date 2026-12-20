import React, { useEffect, useState } from 'react';

const cutoutCache = new Map<string, string>();
const inflightCache = new Map<string, Promise<string>>();
const sharedImageCache = new Map<string, HTMLImageElement>();
const sharedImageInflight = new Map<string, Promise<HTMLImageElement | null>>();

function isCrossOriginUrl(src: string): boolean {
  if (!src || src.startsWith('data:') || src.startsWith('blob:')) return false;
  if (!/^https?:\/\//i.test(src)) return false;
  if (typeof window === 'undefined' || !window.location?.origin) return false;
  try {
    return new URL(src, window.location.origin).origin !== window.location.origin;
  } catch {
    return false;
  }
}

/**
 * 全局统一 UI 贴图加载与内存复用通道（供 preloadUiTextures 与 CutoutImg 共用）：
 * 同源贴图严格保持默认 no-cors 请求模式，100% 命中 <link rel="preload"> 与原生 <img> 缓存，彻底杜绝跨域模式不一致导致的 3~4 倍重复下载！
 */
export function loadSharedImageElement(
  src: string,
  maxRetries = 3,
  fetchPriority: 'high' | 'low' | 'auto' = 'auto',
): Promise<HTMLImageElement | null> {
  if (
    !src ||
    typeof window === 'undefined' ||
    typeof Image === 'undefined'
  ) {
    return Promise.resolve(null);
  }
  const cleanKey = src;
  const hit = sharedImageCache.get(cleanKey);
  if (hit) {
    return Promise.resolve(hit);
  }
  const inflight = sharedImageInflight.get(cleanKey);
  if (inflight) {
    return inflight;
  }

  const task = new Promise<HTMLImageElement | null>((resolve) => {
    let attempt = 0;
    const crossOriginNeeded = isCrossOriginUrl(src);
    const tryLoad = () => {
      const img = new Image();
      if (crossOriginNeeded) {
        img.crossOrigin = 'anonymous';
      }
      img.decoding = 'async';
      if (fetchPriority !== 'auto' && 'fetchPriority' in img) {
        (img as HTMLImageElement & { fetchPriority?: string }).fetchPriority =
          fetchPriority;
      }
      img.onload = () => {
        sharedImageCache.set(cleanKey, img);
        resolve(img);
      };
      img.onerror = () => {
        attempt += 1;
        if (attempt <= maxRetries) {
          window.setTimeout(tryLoad, 420 * attempt);
        } else {
          resolve(null);
        }
      };
      const sep = src.includes('?') ? '&' : '?';
      img.src = attempt === 0 ? src : `${src}${sep}_r=${attempt}`;
    };
    tryLoad();
  }).finally(() => {
    sharedImageInflight.delete(cleanKey);
  });

  sharedImageInflight.set(cleanKey, task);
  return task;
}

interface QueueEntry {
  src: string;
  highPriority: boolean;
  resolve: (out: string) => void;
}

const highQueue: QueueEntry[] = [];
const lowQueue: QueueEntry[] = [];
let activeWorkers = 0;
const MAX_HIGH_CONCURRENCY = 6;

/**
 * 纯函数：四角动态采色 + 两阶段浅底剥离（支持纯白 #FFFFFF 与暖米白 #FFFBF3 绘本底色，并自动透传已有真透明通道 PNG）。
 * 1. 自动采样画布四角背景基准色；若图片已具备真透明边缘则直接透传保留；若底色为深色非浅底图则安全熔断；
 * 2. 阶段一从四边出发按欧氏色距与邻域平滑梯度四连通泛洪剥离外部浅底（兼容纯白、暖米白及底部轻微投影窄桥）；
 * 3. 阶段二在高分辨率原画（>= 64x64）中精准穿透拍喉/发丝闭合浅底内孔，同时通过明暗边界梯度 100% 保护 3D 白色服饰高光；
 * 4. 阶段三对紧贴透明区的 1px 混合边缘执行柔和抗锯齿羽化，彻底消除暖白杂边。
 */
export function removeConnectedWhiteBackdrop(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): { clearedRatio: number; applied: boolean } {
  const total = width * height;
  if (total <= 0 || data.length < total * 4) {
    return { clearedRatio: 0, applied: false };
  }

  // 采样画布四角像素：检测是否已含真透明通道，并计算浅底参考色 (bgR, bgG, bgB)
  const cornerCoords: [number, number][] = [
    [0, 0],
    [width - 1, 0],
    [0, height - 1],
    [width - 1, height - 1],
  ];
  let transparentCorners = 0;
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let opaqueCorners = 0;

  for (const [cx, cy] of cornerCoords) {
    const o = (cy * width + cx) * 4;
    if (data[o + 3] < 128) {
      transparentCorners += 1;
    } else {
      sumR += data[o];
      sumG += data[o + 1];
      sumB += data[o + 2];
      opaqueCorners += 1;
    }
  }

  // 已带真透明通道的 RGBA PNG 直接保留原图，避免二次误蚀
  if (transparentCorners >= 2 || opaqueCorners === 0) {
    return { clearedRatio: 0, applied: false };
  }

  const bgR = sumR / opaqueCorners;
  const bgG = sumG / opaqueCorners;
  const bgB = sumB / opaqueCorners;
  const bgMin = Math.min(bgR, bgG, bgB);
  const bgMax = Math.max(bgR, bgG, bgB);
  const bgChroma = bgMax - bgMin;

  // 仅处理纯白/暖米白/极浅影棚底（如 #FFFFFF、#FFFBF3、#F7F3EB）；深色或高饱和插画背景直接安全熔断
  if (bgMin < 216 || bgChroma > 28) {
    return { clearedRatio: 0, applied: false };
  }

  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const lowerShadowStartY = Math.floor(height * 0.72);
  const footBridgeStartY = Math.floor(height * 0.82);
  const centerBridgeMinX = Math.floor(width * 0.38);
  const centerBridgeMaxX = Math.ceil(width * 0.62);

  // 暖米白底色放宽色度上限，同时用与四角基准色的欧氏色距严格保护浅冷灰蓝/冰银发丝
  const maxBgChroma = Math.max(10, bgChroma + 10);
  const baseDistSq = 28 * 28; // 与四角基准色欧氏距 <= 28（冰银发丝对纯白距约 37，100% 保留）
  const warmMidDistSq = 32 * 32;

  const colorDistSqToBg = (r: number, g: number, b: number): number => {
    const dr = r - bgR;
    const dg = g - bgG;
    const db = b - bgB;
    return dr * dr + dg * dg + db * db;
  };

  const isBackdropPixel = (idx: number, x: number, y: number): boolean => {
    const o = idx * 4;
    if (data[o + 3] < 16) return true;
    const r = data[o];
    const g = data[o + 1];
    const b = data[o + 2];
    const minC = r < g ? (r < b ? r : b) : g < b ? g : b;
    const maxC = r > g ? (r > b ? r : b) : g > b ? g : b;
    const chroma = maxC - minC;
    const distSq = colorDistSqToBg(r, g, b);

    // 紧贴四角基准色的纯白 / 暖米白影棚背景
    if (minC >= 232 && chroma <= maxBgChroma && distSq <= baseDistSq) {
      return true;
    }
    // 轻微渐变浅底（需与基准色极近且低色度）
    if (minC >= 220 && chroma <= Math.max(6, bgChroma + 6) && distSq <= baseDistSq) {
      return true;
    }
    // 底部轻微地面柔光投影过渡
    if (y >= lowerShadowStartY && minC >= 200 && chroma <= maxBgChroma && distSq <= warmMidDistSq) {
      return true;
    }
    if (y >= footBridgeStartY) {
      if (minC >= 188 && chroma <= Math.max(8, bgChroma + 6) && distSq <= 44 * 44) {
        return true;
      }
      if (
        x >= centerBridgeMinX &&
        x <= centerBridgeMaxX &&
        minC >= 154 &&
        chroma <= Math.max(10, bgChroma + 8)
      ) {
        return true;
      }
    }
    return false;
  };

  const tryEnqueueSeed = (idx: number, x: number, y: number): void => {
    if (visited[idx] === 0 && isBackdropPixel(idx, x, y)) {
      visited[idx] = 1;
      queue[tail++] = idx;
    }
  };

  // 从四条边界注入种子
  for (let x = 0; x < width; x++) {
    tryEnqueueSeed(x, x, 0);
    tryEnqueueSeed((height - 1) * width + x, x, height - 1);
  }
  for (let y = 1; y < height - 1; y++) {
    tryEnqueueSeed(y * width, 0, y);
    tryEnqueueSeed(y * width + (width - 1), width - 1, y);
  }

  // 阶段一：四连通泛洪遍历，并统计每一行外围真实背景的平均亮度供内孔自适应比对
  const rowBgSum = new Float64Array(height);
  const rowBgCount = new Int32Array(height);

  while (head < tail) {
    const cur = queue[head++];
    const co = cur * 4;
    const cr = data[co];
    const cg = data[co + 1];
    const cb = data[co + 2];
    const cMin = cr < cg ? (cr < cb ? cr : cb) : cg < cb ? cg : cb;

    const cx = cur % width;
    const cy = (cur - cx) / width;
    rowBgSum[cy] += cMin;
    rowBgCount[cy] += 1;

    const maxStepDiff = cy >= footBridgeStartY ? 20 : 12;

    const checkNeighbor = (nx: number, ny: number): void => {
      const nIdx = ny * width + nx;
      if (visited[nIdx] !== 0) return;
      if (!isBackdropPixel(nIdx, nx, ny)) return;
      const no = nIdx * 4;
      const diff =
        Math.abs(data[no] - cr) +
        Math.abs(data[no + 1] - cg) +
        Math.abs(data[no + 2] - cb);
      if (diff <= maxStepDiff) {
        visited[nIdx] = 1;
        queue[tail++] = nIdx;
      }
    };

    if (cx > 0) checkNeighbor(cx - 1, cy);
    if (cx < width - 1) checkNeighbor(cx + 1, cy);
    if (cy > 0) checkNeighbor(cx, cy - 1);
    if (cy < height - 1) checkNeighbor(cx, cy + 1);
  }

  const outerClearedRatio = tail / total;
  if (outerClearedRatio < 0.06 || outerClearedRatio > 0.94) {
    return { clearedRatio: outerClearedRatio, applied: false };
  }

  // 阶段二：高分辨率立绘/球拍原画闭合浅底内孔穿透（拍喉孔、发丝/手臂闭合缝隙）
  if (total >= 4096) {
    const holeVisited = new Uint8Array(total);
    const compBuf = new Int32Array(total);
    const holeDistSq = 24 * 24;

    const isHoleCandidate = (idx: number): boolean => {
      if (visited[idx] !== 0) return false;
      const o = idx * 4;
      const r = data[o];
      const g = data[o + 1];
      const b = data[o + 2];
      const minC = r < g ? (r < b ? r : b) : g < b ? g : b;
      const maxC = r > g ? (r > b ? r : b) : g > b ? g : b;
      return (
        minC >= 224 &&
        maxC - minC <= maxBgChroma &&
        colorDistSqToBg(r, g, b) <= holeDistSq
      );
    };

    for (let startIdx = 0; startIdx < total; startIdx++) {
      if (holeVisited[startIdx] !== 0 || !isHoleCandidate(startIdx)) continue;

      let cHead = 0;
      let cTail = 0;
      holeVisited[startIdx] = 1;
      compBuf[cTail++] = startIdx;

      let sumMin = 0;
      let sumMinSq = 0;
      let sumRowBg = 0;
      let rowBgHits = 0;
      let sharpBorderCount = 0;
      let softShadingBorderCount = 0;

      while (cHead < cTail) {
        const cur = compBuf[cHead++];
        const co = cur * 4;
        const cr = data[co];
        const cg = data[co + 1];
        const cb = data[co + 2];
        const cMin = cr < cg ? (cr < cb ? cr : cb) : cg < cb ? cg : cb;
        sumMin += cMin;
        sumMinSq += cMin * cMin;

        const cx = cur % width;
        const cy = (cur - cx) / width;
        if (rowBgCount[cy] > 0) {
          sumRowBg += rowBgSum[cy] / rowBgCount[cy];
          rowBgHits += 1;
        }

        for (let d = 0; d < 4; d++) {
          const nx = d === 0 ? cx - 1 : d === 1 ? cx + 1 : cx;
          const ny = d === 2 ? cy - 1 : d === 3 ? cy + 1 : cy;
          if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
          const nIdx = ny * width + nx;

          if (visited[nIdx] === 1) {
            sharpBorderCount += 1;
            continue;
          }

          if (isHoleCandidate(nIdx)) {
            const no = nIdx * 4;
            const diff =
              Math.abs(data[no] - cr) +
              Math.abs(data[no + 1] - cg) +
              Math.abs(data[no + 2] - cb);
            if (diff <= 10) {
              if (holeVisited[nIdx] === 0) {
                holeVisited[nIdx] = 1;
                compBuf[cTail++] = nIdx;
              }
              continue;
            }
          }

          const bo = nIdx * 4;
          const br = data[bo];
          const bg = data[bo + 1];
          const bb = data[bo + 2];
          const bMin = br < bg ? (br < bb ? br : bb) : bg < bb ? bg : bb;
          const bMax = br > bg ? (br > bb ? br : bb) : bg > bb ? bg : bb;
          const bChroma = bMax - bMin;
          const stepDiff =
            Math.abs(br - cr) + Math.abs(bg - cg) + Math.abs(bb - cb);

          if (bChroma >= 15 || bMin < 206 || stepDiff >= 24) {
            sharpBorderCount += 1;
          } else {
            softShadingBorderCount += 1;
          }
        }
      }

      const areaRatio = cTail / total;
      if (cTail < 48 || areaRatio > 0.045) continue;

      const meanMin = sumMin / cTail;
      const variance = Math.max(0, sumMinSq / cTail - meanMin * meanMin);
      const stdMin = Math.sqrt(variance);
      const expectedRowBg = rowBgHits > 0 ? sumRowBg / rowBgHits : bgMin;
      const matchesRowBackdrop = Math.abs(meanMin - expectedRowBg) <= 7.5;
      const borderTotal = Math.max(
        1,
        sharpBorderCount + softShadingBorderCount,
      );
      const sharpRatio = sharpBorderCount / borderTotal;

      const isPureStudioHole =
        (meanMin >= Math.max(240, bgMin - 3) && sharpRatio >= 0.6) ||
        (matchesRowBackdrop &&
          meanMin >= 226 &&
          stdMin <= 3.8 &&
          sharpRatio >= 0.66);

      if (isPureStudioHole) {
        for (let i = 0; i < cTail; i++) {
          const hIdx = compBuf[i];
          visited[hIdx] = 1;
          queue[tail++] = hIdx;
        }
      }
    }
  }

  const clearedRatio = tail / total;
  if (clearedRatio > 0.94) {
    return { clearedRatio: outerClearedRatio, applied: false };
  }

  for (let i = 0; i < tail; i++) {
    const idx = queue[i];
    data[idx * 4 + 3] = 0;
  }

  // 阶段三：对紧贴透明区域的 1px 混合边缘执行柔和抗锯齿羽化（覆盖纯白与暖米白混色边）
  for (let y = 1; y < height - 1; y++) {
    const rowOffset = y * width;
    for (let x = 1; x < width - 1; x++) {
      const idx = rowOffset + x;
      if (visited[idx] !== 0) continue;
      if (
        visited[idx - 1] === 1 ||
        visited[idx + 1] === 1 ||
        visited[idx - width] === 1 ||
        visited[idx + width] === 1
      ) {
        const o = idx * 4;
        const r = data[o];
        const g = data[o + 1];
        const b = data[o + 2];
        const minC = Math.min(r, g, b);
        const dist = Math.sqrt(colorDistSqToBg(r, g, b));
        if (minC >= 198 && dist <= 46) {
          const softAlpha = Math.max(
            24,
            Math.min(232, Math.round((dist / 46) * 245)),
          );
          data[o + 3] = Math.min(data[o + 3], softAlpha);
        }
      }
    }
  }

  return { clearedRatio, applied: true };
}

async function executeCutoutWork(
  src: string,
  highPriority = true,
): Promise<string> {
  const img = await loadSharedImageElement(
    src,
    2,
    highPriority ? 'high' : 'auto',
  );
  if (!img) {
    // 不把失败地址写入永久缓存，允许下次渲染重新尝试加载
    return src;
  }
  try {
    const maxDim = 540;
    const scale = Math.min(
      1,
      maxDim / Math.max(1, img.naturalWidth, img.naturalHeight),
    );
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      cutoutCache.set(src, src);
      return src;
    }

    ctx.drawImage(img, 0, 0, w, h);
    const imgData = ctx.getImageData(0, 0, w, h);
    const res = removeConnectedWhiteBackdrop(imgData.data, w, h);
    if (!res.applied) {
      cutoutCache.set(src, src);
      return src;
    }

    ctx.putImageData(imgData, 0, 0);
    const dataUrl = canvas.toDataURL('image/png');
    cutoutCache.set(src, dataUrl);
    return dataUrl;
  } catch {
    cutoutCache.set(src, src);
    return src;
  }
}

function pumpCutoutQueue(): void {
  while (activeWorkers < MAX_HIGH_CONCURRENCY) {
    let next: QueueEntry | undefined;
    if (highQueue.length > 0) {
      next = highQueue.shift();
    } else if (lowQueue.length > 0 && activeWorkers === 0) {
      next = lowQueue.shift();
    }
    if (!next) break;

    const entry = next;
    activeWorkers += 1;
    void executeCutoutWork(entry.src, entry.highPriority).then((out) => {
      activeWorkers -= 1;
      inflightCache.delete(entry.src);
      entry.resolve(out);
      if (highQueue.length > 0) {
        pumpCutoutQueue();
      } else if (lowQueue.length > 0) {
        window.setTimeout(pumpCutoutQueue, 12);
      }
    });
  }
}

function processCutoutAsync(
  src: string,
  highPriority = true,
): Promise<string> {
  const cached = cutoutCache.get(src);
  if (cached) return Promise.resolve(cached);

  const existing = inflightCache.get(src);
  if (existing) {
    if (highPriority) {
      const lowIdx = lowQueue.findIndex((item) => item.src === src);
      if (lowIdx >= 0) {
        const [promoted] = lowQueue.splice(lowIdx, 1);
        promoted.highPriority = true;
        highQueue.unshift(promoted);
        pumpCutoutQueue();
      }
    }
    return existing;
  }

  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return Promise.resolve(src);
  }

  const task = new Promise<string>((resolve) => {
    const entry: QueueEntry = { src, highPriority, resolve };
    if (highPriority) {
      highQueue.push(entry);
    } else {
      lowQueue.push(entry);
    }
    pumpCutoutQueue();
  });

  inflightCache.set(src, task);
  return task;
}

/** 后台批量低优先级预热角色与球拍透明立绘缓存，自动让路给当前可见屏幕立绘 */
export function preloadCutoutPortraits(urls: string[]): void {
  if (typeof document === 'undefined' || typeof Image === 'undefined') return;
  for (const url of urls) {
    if (url && !cutoutCache.has(url) && !inflightCache.has(url)) {
      void processCutoutAsync(url, false);
    }
  }
}

/** 获取去除了浅底与闭合内孔的透明立绘地址（无论抠图完成或真透明回退均立即可见，绝不永久隐身） */
export function useCutoutPortrait(src: string): {
  resolvedSrc: string;
  isCutout: boolean;
} {
  const [state, setState] = useState<{ src: string; ready: boolean }>(() => {
    const cached = cutoutCache.get(src);
    return {
      src: cached ?? src,
      ready: Boolean(cached) || typeof document === 'undefined',
    };
  });

  useEffect(() => {
    let alive = true;
    const hit = cutoutCache.get(src);
    if (hit) {
      setState({ src: hit, ready: true });
      return;
    }
    setState({ src, ready: false });
    void processCutoutAsync(src, true).then((out) => {
      if (alive) {
        setState({ src: out, ready: true });
      }
    });
    return () => {
      alive = false;
    };
  }, [src]);

  return {
    resolvedSrc: state.src,
    isCutout: state.ready,
  };
}

export interface CutoutImgProps
  extends React.ImgHTMLAttributes<HTMLImageElement> {
  src: string;
}

export const CutoutImg: React.FC<CutoutImgProps> = ({
  src,
  className = '',
  onError,
  ...rest
}) => {
  const { resolvedSrc, isCutout } = useCutoutPortrait(src);
  return React.createElement('img', {
    ...rest,
    src: resolvedSrc,
    decoding: 'async',
    onError: (e: React.SyntheticEvent<HTMLImageElement>) => {
      const el = e.currentTarget;
      const tries = Number(el.dataset.retryCount || '0');
      if (tries < 3 && src && !src.startsWith('data:')) {
        const next = tries + 1;
        el.dataset.retryCount = String(next);
        const clean = src.split('?')[0];
        window.setTimeout(() => {
          el.src = `${clean}?_r=${next}`;
        }, 450 * next);
      }
      onError?.(e);
    },
    className: `${className} ${isCutout ? 'is-cutout' : 'is-raw'}`.trim(),
  });
};
