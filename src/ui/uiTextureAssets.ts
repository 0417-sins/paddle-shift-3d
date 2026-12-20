import type React from 'react';
import { AchievementRarity } from '../career/careerSystem';
import {
  CHARACTER_IDS,
  CHARACTER_ROSTER,
  CORE_PADDLES,
  CORE_PADDLE_IDS,
  PLAYABLE_CHARACTER_IDS,
  getSignaturePaddleProfile,
} from '../config/rosterConfig';
import { ArenaThemeId } from '../types/gameTypes';
import { loadSharedImageElement, preloadCutoutPortraits } from './cutoutImage';

/**
 * 全局 3D 潮玩高饱和纯色 UI 美术贴图、体育馆全景与界面底纹注册表
 * 所有主线贴图均归档于 public/textures/qstyle/ 目录，支持零闪烁预热加载。
 */
export const UI_TEXTURES = {
  // 核心 3D 潮玩徽章、主封面全景、模式门户、双解说员与四大体育馆全景
  titleCoverBg: '/textures/qstyle/title_cover_bg.png',
  titleEmblem: '/textures/qstyle/master_crown_title_emblem.png',
  vsBadge: '/textures/qstyle/vs_badge.png',
  pedestalCute: '/textures/qstyle/pedestal_cute.png',
  modeMasters: '/textures/qstyle/mode_masters.png',
  modeWorldTour: '/textures/qstyle/mode_world_tour.png',
  modeOnlinePvp: '/textures/qstyle/mode_online_pvp.png',
  modeTraining: '/textures/qstyle/mode_training.png',
  modeCodex: '/textures/qstyle/mode_codex.png',
  commentatorLeft: '/textures/qstyle/commentator_left.png',
  commentatorRight: '/textures/qstyle/commentator_right.png',
  arenaSunshine: '/textures/qstyle/arena_sunshine.png',
  arenaBamboo: '/textures/qstyle/arena_bamboo.png',
  arenaCrimson: '/textures/qstyle/arena_crimson.png',
  arenaCyber: '/textures/qstyle/arena_cyber.png',

  // 广播级计分板/解说席与三级/四级界面专属底纹贴图（告别空白惨白底）
  texScoreboardBg: '/textures/qstyle/tex_scoreboard_bg.png',
  texCommentaryBg: '/textures/qstyle/tex_commentary_bg.png',
  texPanelMasters: '/textures/qstyle/tex_panel_masters.png',
  texPanelTour: '/textures/qstyle/tex_panel_tour.png',
  texPanelTraining: '/textures/qstyle/tex_panel_training.png',
  texPanelCodex: '/textures/qstyle/tex_panel_codex.png',

  // 勋章底座与兼容旧别名
  emblemMastersTrophy: '/textures/ui/emblem_masters_trophy.png',
  emblemVsClash: '/textures/qstyle/vs_badge.png',
  emblemTrialsStar: '/textures/ui/emblem_trials_star.png',
  emblemMedalLegendary: '/textures/ui/emblem_medal_legendary.png',
  emblemMedalEpic: '/textures/ui/emblem_medal_epic.png',
  emblemMedalRare: '/textures/ui/emblem_medal_rare.png',
  emblemAcademyPlaybook: '/textures/ui/emblem_academy_playbook.png',
  propFigurinePedestal: '/textures/qstyle/pedestal_cute.png',
  arenaSunshineCoast: '/textures/qstyle/arena_sunshine.png',
  arenaBambooCourtyard: '/textures/qstyle/arena_bamboo.png',
  arenaCrimsonArena: '/textures/qstyle/arena_crimson.png',
  arenaCyberRooftop: '/textures/qstyle/arena_cyber.png',
  bannerTitleStadium: '/textures/qstyle/arena_sunshine.png',
  modeMastersCup: '/textures/qstyle/mode_masters.png',
  modeVersus1v1: '/textures/qstyle/mode_world_tour.png',
  modeTrialsTower: '/textures/qstyle/mode_training.png',
  modeAcademyTraining: '/textures/qstyle/mode_training.png',
  modeCodexWorld: '/textures/qstyle/mode_codex.png',
  texVsComicBackdrop: '/textures/qstyle/arena_cyber.png',
} as const;

const ARENA_BANNER_MAP: Record<ArenaThemeId, string> = {
  sunshine_coast: UI_TEXTURES.arenaSunshine,
  bamboo_courtyard: UI_TEXTURES.arenaBamboo,
  crimson_arena: UI_TEXTURES.arenaCrimson,
  cyber_rooftop: UI_TEXTURES.arenaCyber,
};

const MEDAL_EMBLEM_MAP: Record<AchievementRarity, string> = {
  legendary: UI_TEXTURES.emblemMedalLegendary,
  epic: UI_TEXTURES.emblemMedalEpic,
  rare: UI_TEXTURES.emblemMedalRare,
};

/** 获取四大主题体育馆对应的 16:9 3D 全景插画贴图路径 */
export function getArenaBannerUrl(arenaId: ArenaThemeId): string {
  return ARENA_BANNER_MAP[arenaId] ?? UI_TEXTURES.arenaSunshine;
}

/** 获取三阶稀有度成就对应的勋章贴图路径 */
export function getMedalEmblemUrl(rarity: AchievementRarity): string {
  return MEDAL_EMBLEM_MAP[rarity] ?? UI_TEXTURES.emblemMedalRare;
}

let preloaded = false;
let criticalUiReadyPromise: Promise<void> | null = null;
const preloadedUrlSet = new Set<string>();

/** 带指数退避自动重试与全局共享 Image 实例缓存的单图预热，杜绝与 CutoutImg 产生重复网络下载 */
async function warmSingleImage(
  url: string,
  maxRetries = 3,
  fetchPriority: 'high' | 'low' | 'auto' = 'auto',
): Promise<void> {
  if (
    !url ||
    preloadedUrlSet.has(url) ||
    typeof window === 'undefined' ||
    typeof Image === 'undefined'
  ) {
    return;
  }
  const img = await loadSharedImageElement(url, maxRetries, fetchPriority);
  if (img) {
    preloadedUrlSet.add(url);
  }
}

async function warmImagesWithConcurrency(
  urls: ReadonlyArray<string>,
  concurrency: number,
  maxRetries: number,
  fetchPriority: 'high' | 'low' | 'auto' = 'auto',
): Promise<void> {
  let cursor = 0;
  const workerCount = Math.max(1, Math.min(concurrency, urls.length));
  const workers = Array.from({ length: workerCount }, async () => {
    while (cursor < urls.length) {
      const nextUrl = urls[cursor++];
      await warmSingleImage(nextUrl, maxRetries, fetchPriority);
    }
  });
  await Promise.all(workers);
}

/** React <img> 通用断线自动重试处理器（最多自动重拉 3 次并带缓存穿透参数） */
export function handleImgLoadRetry(
  e: React.SyntheticEvent<HTMLImageElement>,
): void {
  const el = e.currentTarget;
  const orig = el.dataset.origSrc || el.getAttribute('src') || '';
  if (!orig || orig.startsWith('data:')) return;
  if (!el.dataset.origSrc) {
    el.dataset.origSrc = orig;
  }
  const tries = Number(el.dataset.retryCount || '0');
  if (tries >= 3) return;
  const nextTries = tries + 1;
  el.dataset.retryCount = String(nextTries);
  const cleanOrig = orig.split('?')[0];
  window.setTimeout(() => {
    el.src = `${cleanOrig}?_r=${nextTries}&t=${Date.now() % 10000}`;
  }, 450 * nextTries);
}

/**
 * 三波次严格优先级预热全部 UI 贴图与角色立绘：
 * - 第 0 波（高优直通，仅 ~595KB）：首屏徽章 + 模式主大厅 5 张入口插画，返回就绪 Promise 阻塞后台非急需 3D GLB 抢占带宽；
 * - 第 1 波（受控并发 4）：10 位全明星与机器 BOSS 头像立绘 + 局内计分板/解说席核心贴图；
 * - 第 2 波（低优受控并发 3）：其余面板底纹、四大场馆横幅、球拍缩略图与勋章。
 */
export function preloadUiTextures(): Promise<void> {
  if (typeof window === 'undefined' || typeof Image === 'undefined') {
    return Promise.resolve();
  }
  if (preloaded && criticalUiReadyPromise) {
    return criticalUiReadyPromise;
  }
  preloaded = true;

  const wave0 = [
    UI_TEXTURES.titleEmblem,
    UI_TEXTURES.modeMasters,
    UI_TEXTURES.modeWorldTour,
    UI_TEXTURES.modeOnlinePvp,
    UI_TEXTURES.modeTraining,
    UI_TEXTURES.modeCodex,
  ];
  const wave1 = [
    ...CHARACTER_IDS.map((cid) => CHARACTER_ROSTER[cid].portraitUrl),
    UI_TEXTURES.commentatorLeft,
    UI_TEXTURES.commentatorRight,
    ...PLAYABLE_CHARACTER_IDS.map(
      (cid) => getSignaturePaddleProfile(cid).portraitUrl,
    ),
    UI_TEXTURES.vsBadge,
    UI_TEXTURES.pedestalCute,
    UI_TEXTURES.texScoreboardBg,
    UI_TEXTURES.texCommentaryBg,
  ];
  const earlySet = new Set<string>([...wave0, ...wave1]);
  const wave2 = Array.from(
    new Set<string>([
      ...Object.values(UI_TEXTURES),
      ...CORE_PADDLE_IDS.map((pid) => CORE_PADDLES[pid].portraitUrl),
    ]),
  ).filter((u) => !earlySet.has(u));

  const wave0Done = Promise.all(
    wave0.map((u) => warmSingleImage(u, 3, 'high')),
  ).then(() => undefined);

  // 首屏封面主标志与大厅 5 张入口卡片（wave0）完成后立即放行后台低优 3D 看台与场馆模型（2 并发），
  // 同时 wave1 角色/解说员立绘以 3 并发并行预热（3 + 2 <= 5，始终预留同源空闲通道，首屏看台与二级界面双双秒出）
  criticalUiReadyPromise = Promise.race([
    wave0Done,
    new Promise<void>((resolve) => {
      window.setTimeout(resolve, 1400);
    }),
  ]);

  const wave1Done = wave0Done.then(() =>
    warmImagesWithConcurrency(wave1, 3, 3, 'auto').then(() => {
      window.setTimeout(() => {
        preloadCutoutPortraits([
          ...CHARACTER_IDS.map((cid) => CHARACTER_ROSTER[cid].portraitUrl),
          ...PLAYABLE_CHARACTER_IDS.map(
            (cid) => getSignaturePaddleProfile(cid).portraitUrl,
          ),
          UI_TEXTURES.pedestalCute,
          UI_TEXTURES.vsBadge,
        ]);
      }, 60);
    }),
  );

  void wave1Done.then(() => warmImagesWithConcurrency(wave2, 2, 2, 'low'));

  return criticalUiReadyPromise;
}
