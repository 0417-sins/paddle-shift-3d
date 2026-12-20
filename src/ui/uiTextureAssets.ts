import type React from 'react';
import { AchievementRarity } from '../career/careerSystem';
import { ArenaThemeId } from '../types/gameTypes';

/**
 * 全局 3D 潮玩高饱和纯色 UI 美术贴图、体育馆全景与界面底纹注册表
 * 所有主线贴图均归档于 public/textures/qstyle/ 目录，支持零闪烁预热加载。
 */
export const UI_TEXTURES = {
  // 核心 3D 潮玩徽章、主封面全景、模式门户、双解说员与四大体育馆全景
  titleCoverBg: '/textures/qstyle/title_cover_bg.png',
  titleEmblem: '/textures/qstyle/title_emblem.png',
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
const preloadedUrlSet = new Set<string>();

/** 带指数退避自动重试的单图预热，防止海外或弱网偶发超时导致二级界面裂图 */
function warmSingleImage(url: string, maxRetries = 3): Promise<void> {
  if (
    !url ||
    preloadedUrlSet.has(url) ||
    typeof window === 'undefined' ||
    typeof Image === 'undefined'
  ) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    let attempt = 0;
    const tryLoad = () => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        preloadedUrlSet.add(url);
        resolve();
      };
      img.onerror = () => {
        attempt += 1;
        if (attempt <= maxRetries) {
          const delay = 450 * attempt;
          window.setTimeout(() => {
            tryLoad();
          }, delay);
        } else {
          resolve();
        }
      };
      const sep = url.includes('?') ? '&' : '?';
      img.src = attempt === 0 ? url : `${url}${sep}_r=${attempt}`;
    };
    tryLoad();
  });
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

/** 两波次优先级预热全部 UI 贴图与面板底纹：首屏与二级大厅四卡优先零延迟，其余贴图静默并发补齐 */
export function preloadUiTextures(): void {
  if (preloaded || typeof window === 'undefined' || typeof Image === 'undefined') {
    return;
  }
  preloaded = true;

  // 第一波：首屏与二级模式大厅核心四卡 + 局内计分与解说席（最先完成，彻底杜绝进入二级界面空白）
  const wave1 = [
    UI_TEXTURES.titleEmblem,
    UI_TEXTURES.modeMasters,
    UI_TEXTURES.modeWorldTour,
    UI_TEXTURES.modeOnlinePvp,
    UI_TEXTURES.modeTraining,
    UI_TEXTURES.modeCodex,
    UI_TEXTURES.texScoreboardBg,
    UI_TEXTURES.texCommentaryBg,
    UI_TEXTURES.commentatorLeft,
    UI_TEXTURES.commentatorRight,
  ];
  const wave1Set = new Set<string>(wave1);
  const wave2 = Array.from(new Set(Object.values(UI_TEXTURES))).filter(
    (u) => !wave1Set.has(u),
  );

  void Promise.all(wave1.map((u) => warmSingleImage(u, 3))).then(() => {
    for (const u of wave2) {
      void warmSingleImage(u, 2);
    }
  });
}
