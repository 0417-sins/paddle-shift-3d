import * as THREE from 'three';
import { ArenaThemeId } from '../types/gameTypes';

export interface ArenaTextureBundle {
  skyDomeTex: THREE.CanvasTexture;
  outerGroundTex: THREE.CanvasTexture;
  deckTex: THREE.CanvasTexture;
  apronTex: THREE.CanvasTexture;
  courtTex: THREE.CanvasTexture;
  kitchenTex: THREE.CanvasTexture;
  courtBumpTex: THREE.CanvasTexture;
  barrierAdTex: THREE.CanvasTexture;
  stadiumWallTex: THREE.CanvasTexture;
  scoreboardTex: THREE.CanvasTexture;
  scoreboardVictoryTex: THREE.CanvasTexture;
}

const bundleCache = new Map<ArenaThemeId, ArenaTextureBundle>();
let sharedCourtBump: THREE.CanvasTexture | null = null;

function createCanvas2D(
  width: number,
  height: number,
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = canvas.getContext('2d');
  } catch {
    return null;
  }
  if (!ctx) return null;
  return { canvas, ctx };
}

function makeTiledTexture(
  canvas: HTMLCanvasElement,
  repX: number,
  repY: number,
  isColor = true,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repX, repY);
  tex.anisotropy = 8;
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** 绘制利落潮流运动几何匹克球徽标（现代电竞/大厂体育风，非儿童绘本笑脸） */
function drawProPickleballEmblem(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  ballHex: string,
  holeHex: string,
  ringHex?: string,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  if (ringHex) {
    ctx.strokeStyle = ringHex;
    ctx.lineWidth = Math.max(3, r * 0.14);
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.18, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = ballHex;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = holeHex;
  const pts: Array<[number, number]> = [
    [0, 0],
    [-r * 0.44, -r * 0.34],
    [r * 0.44, -r * 0.34],
    [-r * 0.44, r * 0.34],
    [r * 0.44, r * 0.34],
    [0, -r * 0.58],
    [0, r * 0.58],
  ];
  for (const [hx, hy] of pts) {
    ctx.beginPath();
    ctx.arc(hx, hy, r * 0.12, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** 共享专业丙烯酸赛场细颗粒微凹凸法线高度贴图 */
function getSharedCourtBumpTexture(): THREE.CanvasTexture | null {
  if (sharedCourtBump) return sharedCourtBump;
  const pair = createCanvas2D(256, 256);
  if (!pair) return null;
  const { canvas, ctx } = pair;
  const img = ctx.createImageData(256, 256);
  let seed = 1337;
  const rand = (): number => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < img.data.length; i += 4) {
    const grain = Math.floor(122 + (rand() - 0.5) * 38);
    img.data[i] = grain;
    img.data[i + 1] = grain;
    img.data[i + 2] = grain;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  sharedCourtBump = makeTiledTexture(canvas, 10, 20, false);
  return sharedCourtBump;
}

/** 绘制 360° 高饱和纯色系列潮流赛事天空穹顶贴图 */
function buildSkyDomeTexture(themeId: ArenaThemeId): THREE.CanvasTexture | null {
  const pair = createCanvas2D(1536, 768);
  if (!pair) return null;
  const { canvas, ctx } = pair;
  const w = canvas.width;
  const h = canvas.height;
  const horizonY = Math.round(h * 0.58);

  const drawSculptedCloud = (
    cx: number,
    cy: number,
    scale: number,
    shadeHex: string,
    bodyHex: string,
  ): void => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);
    ctx.fillStyle = shadeHex;
    for (const [ox, oy, r] of [
      [-52, 13, 27],
      [-15, 15, 35],
      [26, 15, 31],
      [56, 16, 23],
    ]) {
      ctx.beginPath();
      ctx.arc(ox, oy, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = bodyHex;
    for (const [ox, oy, r] of [
      [-52, 6, 28],
      [-17, -7, 39],
      [24, -2, 34],
      [55, 7, 24],
    ]) {
      ctx.beginPath();
      ctx.arc(ox, oy, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  };

  if (themeId === 'sunshine_coast') {
    // 纯正高饱和电光海滨蓝晴空
    const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
    skyGrad.addColorStop(0, '#0055EE');
    skyGrad.addColorStop(0.42, '#0091FF');
    skyGrad.addColorStop(0.8, '#4DD4FF');
    skyGrad.addColorStop(1, '#E4F8FF');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, w, horizonY + 12);

    const sunX = w * 0.24;
    const sunY = h * 0.22;
    const sunGlow = ctx.createRadialGradient(sunX, sunY, 16, sunX, sunY, 270);
    sunGlow.addColorStop(0, 'rgba(255, 255, 240, 0.98)');
    sunGlow.addColorStop(0.24, 'rgba(255, 214, 51, 0.52)');
    sunGlow.addColorStop(0.6, 'rgba(255, 190, 0, 0.14)');
    sunGlow.addColorStop(1, 'rgba(255, 190, 0, 0)');
    ctx.fillStyle = sunGlow;
    ctx.fillRect(0, 0, w, horizonY);

    drawSculptedCloud(w * 0.12, h * 0.34, 1.15, 'rgba(92, 188, 255, 0.52)', '#FFFFFF');
    drawSculptedCloud(w * 0.39, h * 0.27, 1.38, 'rgba(92, 188, 255, 0.52)', '#FFFFFF');
    drawSculptedCloud(w * 0.65, h * 0.32, 1.22, 'rgba(92, 188, 255, 0.52)', '#FFFFFF');
    drawSculptedCloud(w * 0.88, h * 0.26, 1.3, 'rgba(92, 188, 255, 0.52)', '#FFFFFF');

    // 明艳晴空碧海与纯翡翠海岛远景
    ctx.fillStyle = '#00B8FF';
    ctx.fillRect(0, horizonY - 8, w, h - horizonY + 8);
    ctx.fillStyle = '#00C968';
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let x = 0; x <= w; x += 24) {
      const y = horizonY + 12 - Math.sin((x / w) * Math.PI * 6) * 20 - Math.cos((x / w) * Math.PI * 10) * 10;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();
  } else if (themeId === 'bamboo_courtyard') {
    // 高饱和翡翠晴天与阳光金远景
    const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
    skyGrad.addColorStop(0, '#009E73');
    skyGrad.addColorStop(0.45, '#19D49B');
    skyGrad.addColorStop(0.82, '#A7F5D4');
    skyGrad.addColorStop(1, '#F5FFF9');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, w, horizonY + 12);

    const sunGlow = ctx.createRadialGradient(w * 0.72, h * 0.24, 16, w * 0.72, h * 0.24, 280);
    sunGlow.addColorStop(0, 'rgba(255, 252, 224, 0.98)');
    sunGlow.addColorStop(0.32, 'rgba(255, 190, 0, 0.5)');
    sunGlow.addColorStop(1, 'rgba(255, 190, 0, 0)');
    ctx.fillStyle = sunGlow;
    ctx.fillRect(0, 0, w, horizonY);

    drawSculptedCloud(w * 0.2, h * 0.3, 1.15, 'rgba(72, 214, 165, 0.45)', '#FFFFFF');
    drawSculptedCloud(w * 0.54, h * 0.27, 1.25, 'rgba(72, 214, 165, 0.45)', '#FFFFFF');
    drawSculptedCloud(w * 0.85, h * 0.33, 1.1, 'rgba(72, 214, 165, 0.45)', '#FFFFFF');

    const drawPeaks = (
      baseY: number,
      amp: number,
      freq: number,
      phase: number,
      fill: string,
    ): void => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w; x += 14) {
        const y =
          baseY -
          Math.sin((x / w) * Math.PI * freq + phase) * amp -
          Math.cos((x / w) * Math.PI * (freq * 2) + phase) * (amp * 0.38);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();
    };
    drawPeaks(horizonY - 10, 44, 4, 0.5, '#00A872');
    drawPeaks(horizonY + 10, 32, 6, 1.8, '#007E56');
    ctx.fillStyle = '#006E4B';
    ctx.fillRect(0, horizonY + 26, w, h - horizonY);
  } else if (themeId === 'crimson_arena') {
    // 炽阳红土大满贯馆：灿烂黄金大满贯晴空 + 炽热红金地平线
    const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
    skyGrad.addColorStop(0, '#0050D8');
    skyGrad.addColorStop(0.38, '#1B82FF');
    skyGrad.addColorStop(0.75, '#FF9E52');
    skyGrad.addColorStop(1, '#FFE6A0');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, w, horizonY + 12);

    const sunX = w * 0.52;
    const sunY = h * 0.24;
    const sunGlow = ctx.createRadialGradient(sunX, sunY, 18, sunX, sunY, 310);
    sunGlow.addColorStop(0, 'rgba(255, 254, 232, 0.98)');
    sunGlow.addColorStop(0.26, 'rgba(255, 198, 36, 0.62)');
    sunGlow.addColorStop(0.62, 'rgba(255, 108, 48, 0.22)');
    sunGlow.addColorStop(1, 'rgba(255, 108, 48, 0)');
    ctx.fillStyle = sunGlow;
    ctx.fillRect(0, 0, w, horizonY);

    drawSculptedCloud(w * 0.14, h * 0.3, 1.2, 'rgba(255, 176, 118, 0.56)', '#FFFDF7');
    drawSculptedCloud(w * 0.42, h * 0.26, 1.35, 'rgba(255, 176, 118, 0.56)', '#FFFDF7');
    drawSculptedCloud(w * 0.74, h * 0.29, 1.25, 'rgba(255, 176, 118, 0.56)', '#FFFDF7');

    // 大满贯红金凯旋穹顶远景
    ctx.fillStyle = '#C83520';
    ctx.fillRect(0, horizonY - 8, w, h - horizonY + 8);
    ctx.fillStyle = '#FFBE00';
    ctx.fillRect(0, horizonY - 6, w, 5);
  } else {
    // 高饱和电音紫 + 电光蓝 + 晴空青电竞暮光星穹
    const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
    skyGrad.addColorStop(0, '#0B1230');
    skyGrad.addColorStop(0.4, '#1B1C6E');
    skyGrad.addColorStop(0.76, '#4C18B8');
    skyGrad.addColorStop(1, '#7B2FFF');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, w, horizonY + 12);

    const aurora = ctx.createLinearGradient(0, horizonY - 165, w, horizonY - 10);
    aurora.addColorStop(0, 'rgba(0, 209, 255, 0.42)');
    aurora.addColorStop(0.4, 'rgba(255, 46, 84, 0.36)');
    aurora.addColorStop(0.75, 'rgba(196, 255, 14, 0.32)');
    aurora.addColorStop(1, 'rgba(123, 47, 255, 0.38)');
    ctx.fillStyle = aurora;
    ctx.fillRect(0, horizonY - 175, w, 180);

    let s = 901;
    for (let i = 0; i < 150; i++) {
      s = (s * 48271) % 2147483647;
      const sx = ((s % 1000) / 1000) * w;
      s = (s * 48271) % 2147483647;
      const sy = ((s % 1000) / 1000) * (horizonY * 0.72);
      ctx.fillStyle = i % 4 === 0 ? '#00D1FF' : i % 6 === 0 ? '#C4FF0E' : '#FFFFFF';
      ctx.globalAlpha = 0.65 + (i % 3) * 0.12;
      ctx.fillRect(sx, sy, i % 5 === 0 ? 3 : 2, i % 5 === 0 ? 3 : 2);
    }
    ctx.globalAlpha = 1;

    // 利落潮玩都市电竞天际线
    ctx.fillStyle = '#0F1B35';
    ctx.fillRect(0, horizonY, w, h - horizonY);
    let bx = 0;
    let idx = 0;
    while (bx < w) {
      const bw = 34 + ((idx * 23) % 44);
      const bh = 42 + ((idx * 31) % 104);
      drawRoundedRectPath(ctx, bx + 2, horizonY - bh + 20, bw - 6, bh + 18, 6);
      ctx.fillStyle = idx % 2 === 0 ? '#132248' : '#1B2D5C';
      ctx.fill();
      ctx.fillStyle = idx % 3 === 0 ? '#00D1FF' : idx % 3 === 1 ? '#FF2E54' : '#C4FF0E';
      ctx.fillRect(bx + 5, horizonY - bh + 24, bw - 12, 4);
      for (let wy = horizonY - bh + 38; wy < horizonY + 6; wy += 13) {
        for (let wx = bx + 8; wx < bx + bw - 12; wx += 11) {
          if ((wx + wy + idx) % 3 !== 0) {
            ctx.fillStyle =
              (wx + idx) % 2 === 0
                ? 'rgba(0, 209, 255, 0.72)'
                : 'rgba(255, 190, 0, 0.72)';
            ctx.fillRect(wx, wy, 4, 6);
          }
        }
      }
      bx += bw;
      idx += 1;
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** 场馆外围高饱和纯色锦标赛草坪 / 翠玉坪 / 电竞网格甲板 */
function buildOuterGroundTexture(
  themeId: ArenaThemeId,
): THREE.CanvasTexture | null {
  const pair = createCanvas2D(512, 512);
  if (!pair) return null;
  const { canvas, ctx } = pair;

  if (themeId === 'sunshine_coast') {
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#00C968' : '#00B55D';
      ctx.fillRect(0, i * 64, 512, 64);
    }
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    for (let i = 0; i < 500; i++) {
      ctx.fillRect((i * 89) % 512, (i * 149) % 512, 2, 5);
    }
  } else if (themeId === 'bamboo_courtyard') {
    ctx.fillStyle = '#009E60';
    ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = 'rgba(196, 255, 14, 0.16)';
    ctx.lineWidth = 3;
    for (let y = 16; y < 512; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(170, y + 6, 340, y - 6, 512, y);
      ctx.stroke();
    }
  } else if (themeId === 'crimson_arena') {
    // 炽阳红土外广场红陶大满贯铺装
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#C93822' : '#B52E1B';
      ctx.fillRect(0, i * 64, 512, 64);
    }
    ctx.strokeStyle = 'rgba(255, 190, 0, 0.24)';
    ctx.lineWidth = 3;
    for (let p = 0; p <= 512; p += 128) {
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, 512);
      ctx.stroke();
    }
  } else {
    ctx.fillStyle = '#0F1B35';
    ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = 'rgba(0, 209, 255, 0.25)';
    ctx.lineWidth = 2;
    for (let p = 0; p <= 512; p += 64) {
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, 512);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, p);
      ctx.lineTo(512, p);
      ctx.stroke();
    }
    for (let x = 64; x < 512; x += 128) {
      for (let y = 64; y < 512; y += 128) {
        ctx.fillStyle = (x + y) % 256 === 0 ? '#FF2E54' : '#C4FF0E';
        ctx.beginPath();
        ctx.arc(x, y, 4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  return makeTiledTexture(canvas, 10, 10);
}

/** 体育馆内圈广场高亮纯净地砖贴图 */
function buildPlazaDeckTexture(
  themeId: ArenaThemeId,
): THREE.CanvasTexture | null {
  const pair = createCanvas2D(512, 512);
  if (!pair) return null;
  const { canvas, ctx } = pair;

  if (themeId === 'sunshine_coast') {
    ctx.fillStyle = '#EDF3FA';
    ctx.fillRect(0, 0, 512, 512);
    const step = 128;
    for (let y = 0; y < 512; y += step) {
      for (let x = 0; x < 512; x += step) {
        drawRoundedRectPath(ctx, x + 4, y + 4, step - 8, step - 8, 10);
        ctx.fillStyle = ((x + y) / step) % 2 === 0 ? '#FFFFFF' : '#E3EEFA';
        ctx.fill();
        ctx.strokeStyle = 'rgba(0, 102, 255, 0.14)';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
  } else if (themeId === 'bamboo_courtyard') {
    ctx.fillStyle = '#E8F4EE';
    ctx.fillRect(0, 0, 512, 512);
    const step = 128;
    for (let y = 0; y < 512; y += step) {
      for (let x = 0; x < 512; x += step) {
        drawRoundedRectPath(ctx, x + 4, y + 4, step - 8, step - 8, 10);
        ctx.fillStyle = ((x + y) / step) % 2 === 0 ? '#F7FCF9' : '#DDF0E6';
        ctx.fill();
        ctx.strokeStyle = 'rgba(0, 201, 104, 0.22)';
        ctx.lineWidth = 2.5;
        ctx.stroke();
      }
    }
  } else if (themeId === 'crimson_arena') {
    // 炽阳红土大满贯白金大理石广场砖
    ctx.fillStyle = '#FFF6EC';
    ctx.fillRect(0, 0, 512, 512);
    const step = 128;
    for (let y = 0; y < 512; y += step) {
      for (let x = 0; x < 512; x += step) {
        drawRoundedRectPath(ctx, x + 4, y + 4, step - 8, step - 8, 10);
        ctx.fillStyle = ((x + y) / step) % 2 === 0 ? '#FFFFFF' : '#FBECE0';
        ctx.fill();
        ctx.strokeStyle = 'rgba(232, 69, 42, 0.22)';
        ctx.lineWidth = 2.5;
        ctx.stroke();
      }
    }
  } else {
    ctx.fillStyle = '#142347';
    ctx.fillRect(0, 0, 512, 512);
    const step = 128;
    for (let y = 0; y < 512; y += step) {
      for (let x = 0; x < 512; x += step) {
        drawRoundedRectPath(ctx, x + 4, y + 4, step - 8, step - 8, 10);
        ctx.fillStyle = ((x + y) / step) % 2 === 0 ? '#1A2D5A' : '#111F40';
        ctx.fill();
        ctx.strokeStyle = 'rgba(0, 209, 255, 0.28)';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
  }

  return makeTiledTexture(canvas, 5, 7);
}

/** 球场外沿高饱和纯色缓冲区防滑地胶贴图 */
function buildApronTexture(themeId: ArenaThemeId): THREE.CanvasTexture | null {
  const pair = createCanvas2D(512, 512);
  if (!pair) return null;
  const { canvas, ctx } = pair;
  const baseHex =
    themeId === 'sunshine_coast'
      ? '#00B8FF'
      : themeId === 'bamboo_courtyard'
        ? '#008C60'
        : themeId === 'crimson_arena'
          ? '#0055FF'
          : '#1B2A6B';
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 512, 512);

  ctx.strokeStyle =
    themeId === 'cyber_rooftop'
      ? 'rgba(0, 209, 255, 0.22)'
      : 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = 6;
  for (let i = -512; i < 1024; i += 44) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 512, 512);
    ctx.stroke();
  }
  return makeTiledTexture(canvas, 4, 6);
}

/** 高饱和纯色系列职业丙烯酸主球场 / 厨房区贴图（宝蓝+亮橙红 / 翡翠绿+阳光金 / 电光蓝+烈焰玫红） */
function buildCourtSurfaceTexture(
  themeId: ArenaThemeId,
  isKitchen: boolean,
): THREE.CanvasTexture | null {
  const w = 512;
  const h = isKitchen ? 384 : 1024;
  const pair = createCanvas2D(w, h);
  if (!pair) return null;
  const { canvas, ctx } = pair;

  const baseHex = isKitchen
    ? themeId === 'sunshine_coast'
      ? '#FF4426'
      : themeId === 'bamboo_courtyard'
        ? '#FFAD00'
        : themeId === 'crimson_arena'
          ? '#FFBE00'
          : '#FF1E6E'
    : themeId === 'sunshine_coast'
      ? '#0066FF'
      : themeId === 'bamboo_courtyard'
        ? '#00A86B'
        : themeId === 'crimson_arena'
          ? '#E8452A'
          : '#1548EB';

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, w, h);

  // 利落锦标赛双辊涂宽幅微色差带
  const bands = isKitchen ? 4 : 8;
  const bh = h / bands;
  for (let i = 0; i < bands; i++) {
    ctx.fillStyle =
      i % 2 === 0 ? 'rgba(255, 255, 255, 0.055)' : 'rgba(15, 27, 53, 0.045)';
    ctx.fillRect(0, i * bh, w, bh);
  }

  if (isKitchen) {
    ctx.strokeStyle =
      themeId === 'cyber_rooftop'
        ? 'rgba(0, 209, 255, 0.22)'
        : 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 5;
    for (let i = -h; i < w + h; i += 30) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + h, h);
      ctx.stroke();
    }
  } else {
    // 现代几何赛事匹克球水印（专业体育大厂质感）
    for (const cy of [h * 0.18, h * 0.82]) {
      drawProPickleballEmblem(
        ctx,
        w * 0.5,
        cy,
        46,
        'rgba(255, 255, 255, 0.11)',
        baseHex,
        'rgba(255, 255, 255, 0.18)',
      );
    }
  }

  // 细腻石英砂防滑微噪点
  let seed = isKitchen ? 4099 : 2027;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.065)';
  for (let i = 0; i < (isKitchen ? 1200 : 2800); i++) {
    seed = (seed * 16807) % 2147483647;
    const rx = seed % w;
    seed = (seed * 16807) % 2147483647;
    const ry = seed % h;
    ctx.fillRect(rx, ry, 2, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

/** 球场四周高饱和纯色巡回赛官方广告挡板贴图 */
function buildBarrierSponsorTexture(
  themeId: ArenaThemeId,
): THREE.CanvasTexture | null {
  const pair = createCanvas2D(1024, 192);
  if (!pair) return null;
  const { canvas, ctx } = pair;

  const bgMain = '#0F1B35';
  const bandColor =
    themeId === 'sunshine_coast'
      ? '#0066FF'
      : themeId === 'bamboo_courtyard'
        ? '#00C968'
        : themeId === 'crimson_arena'
          ? '#E8452A'
          : '#7B2FFF';
  const accentColor =
    themeId === 'sunshine_coast'
      ? '#C4FF0E'
      : themeId === 'bamboo_courtyard'
        ? '#FFBE00'
        : themeId === 'crimson_arena'
          ? '#FFBE00'
          : '#00D1FF';
  const slashColor =
    themeId === 'sunshine_coast'
      ? '#FF2E54'
      : themeId === 'bamboo_courtyard'
        ? '#FF2E54'
        : themeId === 'crimson_arena'
          ? '#0055FF'
          : '#C4FF0E';

  ctx.fillStyle = bgMain;
  ctx.fillRect(0, 0, 1024, 192);

  // 顶部与底部高饱和纯色边框条
  ctx.fillStyle = bandColor;
  ctx.fillRect(0, 0, 1024, 18);
  ctx.fillStyle = accentColor;
  ctx.fillRect(0, 174, 1024, 18);

  // 速度斜切色块
  ctx.fillStyle = slashColor;
  for (const sx of [24, 536]) {
    ctx.beginPath();
    ctx.moveTo(sx, 18);
    ctx.lineTo(sx + 46, 18);
    ctx.lineTo(sx + 16, 174);
    ctx.lineTo(sx - 30, 174);
    ctx.closePath();
    ctx.fill();
  }

  ctx.textBaseline = 'middle';
  for (const cx of [276, 788]) {
    drawProPickleballEmblem(ctx, cx - 156, 96, 26, accentColor, bgMain);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'italic 900 42px "Microsoft YaHei UI", "PingFang SC", sans-serif';
    ctx.fillText('破界匹克球', cx - 114, 84);

    ctx.fillStyle = accentColor;
    ctx.font = '900 22px "Microsoft YaHei UI", "PingFang SC", sans-serif';
    const subLabel =
      themeId === 'sunshine_coast'
        ? 'PADDLE SHIFT · 阳光海滨公开赛'
        : themeId === 'bamboo_courtyard'
          ? 'PADDLE SHIFT · 竹韵国潮大师赛'
          : themeId === 'crimson_arena'
            ? 'PADDLE SHIFT · 炽阳红土大满贯'
            : 'PADDLE SHIFT · 星霓电音穹顶杯';
    ctx.fillText(subLabel, cx - 112, 128);
  }

  return makeTiledTexture(canvas, 2, 1);
}

/** 体育馆看台外墙与阶梯立面高饱和纯色丝缎建筑贴图 */
function buildStadiumWallTexture(
  themeId: ArenaThemeId,
): THREE.CanvasTexture | null {
  const pair = createCanvas2D(512, 512);
  if (!pair) return null;
  const { canvas, ctx } = pair;

  if (themeId === 'sunshine_coast') {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, 512, 512);
    for (let x = 0; x < 512; x += 32) {
      ctx.fillStyle = (x / 32) % 2 === 0 ? '#F2F7FF' : '#FFFFFF';
      ctx.fillRect(x, 0, 26, 512);
    }
    ctx.fillStyle = '#0066FF';
    ctx.fillRect(0, 0, 512, 42);
    ctx.fillStyle = '#FFBE00';
    ctx.fillRect(0, 476, 512, 36);
  } else if (themeId === 'bamboo_courtyard') {
    ctx.fillStyle = '#F7FCF9';
    ctx.fillRect(0, 0, 512, 512);
    for (let x = 0; x < 512; x += 48) {
      ctx.fillStyle = (x / 48) % 2 === 0 ? '#E8F7EF' : '#F7FCF9';
      ctx.fillRect(x, 0, 42, 512);
    }
    ctx.fillStyle = '#00C968';
    ctx.fillRect(0, 0, 512, 42);
    ctx.fillStyle = '#FFBE00';
    ctx.fillRect(0, 476, 512, 36);
  } else if (themeId === 'crimson_arena') {
    // 炽阳红土大满贯馆：纯白红金大满贯立面
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, 512, 512);
    for (let x = 0; x < 512; x += 36) {
      ctx.fillStyle = (x / 36) % 2 === 0 ? '#FFF3EE' : '#FFFFFF';
      ctx.fillRect(x, 0, 30, 512);
    }
    ctx.fillStyle = '#E8452A';
    ctx.fillRect(0, 0, 512, 44);
    ctx.fillStyle = '#FFBE00';
    ctx.fillRect(0, 474, 512, 38);
  } else {
    ctx.fillStyle = '#142347';
    ctx.fillRect(0, 0, 512, 512);
    for (let x = 0; x < 512; x += 48) {
      ctx.fillStyle = (x / 48) % 2 === 0 ? '#1B2E5C' : '#132042';
      ctx.fillRect(x, 0, 40, 512);
    }
    ctx.fillStyle = '#00D1FF';
    ctx.fillRect(0, 0, 512, 38);
    ctx.fillStyle = '#7B2FFF';
    ctx.fillRect(0, 474, 512, 38);
  }

  return makeTiledTexture(canvas, 4, 1);
}

/** 北侧主看台大型高对比电竞体育馆 LED 计分大屏贴图（常规赛事态 / 获胜冠军庆典态） */
function buildScoreboardTexture(
  themeId: ArenaThemeId,
  victoryMode: boolean,
): THREE.CanvasTexture | null {
  const pair = createCanvas2D(1024, 512);
  if (!pair) return null;
  const { canvas, ctx } = pair;

  const primaryHex =
    themeId === 'sunshine_coast'
      ? '#0066FF'
      : themeId === 'bamboo_courtyard'
        ? '#00C968'
        : themeId === 'crimson_arena'
          ? '#E8452A'
          : '#7B2FFF';
  const accentHex =
    themeId === 'sunshine_coast'
      ? '#C4FF0E'
      : themeId === 'bamboo_courtyard'
        ? '#FFBE00'
        : themeId === 'crimson_arena'
          ? '#FFBE00'
          : '#00D1FF';

  // 纯粹深藏青高对比 LED 屏底
  ctx.fillStyle = '#0F1B35';
  ctx.fillRect(0, 0, 1024, 512);

  // LED 像素点阵质感
  ctx.fillStyle = 'rgba(255, 255, 255, 0.03)';
  for (let y = 0; y < 512; y += 8) {
    ctx.fillRect(0, y, 1024, 2);
  }
  for (let x = 0; x < 1024; x += 8) {
    ctx.fillRect(x, 0, 2, 512);
  }

  // 顶部高饱和纯色赛事彩条
  const barColors = ['#0066FF', '#00D1FF', '#C4FF0E', '#FFBE00', '#FF2E54', '#7B2FFF'];
  const segW = 1024 / barColors.length;
  for (let i = 0; i < barColors.length; i++) {
    ctx.fillStyle = barColors[i];
    ctx.fillRect(i * segW, 0, segW + 1, 28);
  }

  // 左右对称速度斜杠装饰
  ctx.fillStyle = victoryMode ? '#FFBE00' : primaryHex;
  ctx.beginPath();
  ctx.moveTo(0, 28);
  ctx.lineTo(130, 28);
  ctx.lineTo(75, 484);
  ctx.lineTo(0, 484);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = victoryMode ? '#FF2E54' : accentHex;
  ctx.beginPath();
  ctx.moveTo(1024, 28);
  ctx.lineTo(894, 28);
  ctx.lineTo(949, 484);
  ctx.lineTo(1024, 484);
  ctx.closePath();
  ctx.fill();

  // 中央大圆角展示框
  drawRoundedRectPath(ctx, 112, 58, 800, 316, 36);
  ctx.fillStyle = victoryMode ? '#14244A' : '#132245';
  ctx.fill();
  ctx.strokeStyle = victoryMode ? '#FFBE00' : accentHex;
  ctx.lineWidth = 8;
  ctx.stroke();

  // 左右专业几何匹克球徽标
  drawProPickleballEmblem(
    ctx,
    194,
    216,
    46,
    victoryMode ? '#FFBE00' : accentHex,
    '#0F1B35',
    '#FFFFFF',
  );
  drawProPickleballEmblem(
    ctx,
    830,
    216,
    46,
    victoryMode ? '#C4FF0E' : '#FF2E54',
    '#0F1B35',
    '#FFFFFF',
  );

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (victoryMode) {
    ctx.fillStyle = '#FFBE00';
    ctx.font = 'italic 900 74px "Microsoft YaHei UI", "PingFang SC", sans-serif';
    ctx.fillText('CHAMPION · 冠军诞生', 512, 178);

    drawRoundedRectPath(ctx, 272, 242, 480, 68, 34);
    ctx.fillStyle = '#FF2E54';
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '900 34px "Microsoft YaHei UI", "PingFang SC", sans-serif';
    ctx.fillText('全场起立欢呼 · 荣耀登顶', 512, 278);
  } else {
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'italic 900 66px "Microsoft YaHei UI", "PingFang SC", sans-serif';
    ctx.fillText('破界匹克球大师馆', 512, 176);

    const arenaSubtitle =
      themeId === 'sunshine_coast'
        ? 'SUNSHINE ARENA · 阳光海滨中心球场'
        : themeId === 'bamboo_courtyard'
          ? 'JADE PAVILION · 竹韵国潮竞技馆'
          : themeId === 'crimson_arena'
            ? 'CRIMSON GRAND SLAM · 炽阳红土大满贯'
            : 'NEON DOME · 星霓电音穹顶馆';
    drawRoundedRectPath(ctx, 242, 242, 540, 66, 33);
    ctx.fillStyle = primaryHex;
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '900 28px "Microsoft YaHei UI", "PingFang SC", sans-serif';
    ctx.fillText(arenaSubtitle, 512, 276);
  }

  // 底部高饱和荧光滚屏播报带
  drawRoundedRectPath(ctx, 112, 398, 800, 68, 34);
  ctx.fillStyle = victoryMode ? '#C4FF0E' : accentHex;
  ctx.fill();

  ctx.fillStyle = '#0F1B35';
  ctx.font = '900 30px "Microsoft YaHei UI", "PingFang SC", sans-serif';
  ctx.fillText(
    victoryMode
      ? '★ VICTORY CELEBRATION · 破界大满贯冠军庆典 ★'
      : '★ PADDLE SHIFT PRO · 完美甜点 · 极限弹反 · 破界开战 ★',
    512,
    434,
  );

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

export function getArenaTextureBundle(
  themeId: ArenaThemeId,
): ArenaTextureBundle | null {
  const cached = bundleCache.get(themeId);
  if (cached) return cached;

  const skyDomeTex = buildSkyDomeTexture(themeId);
  const outerGroundTex = buildOuterGroundTexture(themeId);
  const deckTex = buildPlazaDeckTexture(themeId);
  const apronTex = buildApronTexture(themeId);
  const courtTex = buildCourtSurfaceTexture(themeId, false);
  const kitchenTex = buildCourtSurfaceTexture(themeId, true);
  const courtBumpTex = getSharedCourtBumpTexture();
  const barrierAdTex = buildBarrierSponsorTexture(themeId);
  const stadiumWallTex = buildStadiumWallTexture(themeId);
  const scoreboardTex = buildScoreboardTexture(themeId, false);
  const scoreboardVictoryTex = buildScoreboardTexture(themeId, true);

  if (
    !skyDomeTex ||
    !outerGroundTex ||
    !deckTex ||
    !apronTex ||
    !courtTex ||
    !kitchenTex ||
    !courtBumpTex ||
    !barrierAdTex ||
    !stadiumWallTex ||
    !scoreboardTex ||
    !scoreboardVictoryTex
  ) {
    return null;
  }

  const bundle: ArenaTextureBundle = {
    skyDomeTex,
    outerGroundTex,
    deckTex,
    apronTex,
    courtTex,
    kitchenTex,
    courtBumpTex,
    barrierAdTex,
    stadiumWallTex,
    scoreboardTex,
    scoreboardVictoryTex,
  };
  bundleCache.set(themeId, bundle);
  return bundle;
}
