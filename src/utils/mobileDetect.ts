import { useEffect, useState } from 'react';
import type { TouchControlsMode } from '../career/careerSystem';

export interface MobileViewportInfo {
  width: number;
  height: number;
  isPortrait: boolean;
  isCoarsePointer: boolean;
  isCompactViewport: boolean;
  isMobileLayout: boolean;
  isMobileLandscape: boolean;
}

/**
 * 纯函数：根据窗口尺寸与指针特性判断当前是否处于移动端紧凑/触控布局。
 * 在无 DOM 的测试环境中返回标准桌面尺寸默认值。
 */
export function evaluateMobileViewport(
  width: number,
  height: number,
  isCoarsePointer: boolean,
): MobileViewportInfo {
  const safeW = Math.max(1, Math.round(width));
  const safeH = Math.max(1, Math.round(height));
  const isPortrait = safeH > safeW;
  const isMobileLandscape = !isPortrait && safeH <= 540 && safeW <= 980;
  const isCompactViewport = safeW <= 900 || isMobileLandscape;
  const isMobileLayout = isCompactViewport || (isCoarsePointer && safeW <= 1180);

  return {
    width: safeW,
    height: safeH,
    isPortrait,
    isCoarsePointer,
    isCompactViewport,
    isMobileLayout,
    isMobileLandscape,
  };
}

export function readCurrentMobileViewport(): MobileViewportInfo {
  if (typeof window === 'undefined') {
    return evaluateMobileViewport(1280, 720, false);
  }
  const width = window.visualViewport?.width ?? window.innerWidth ?? 1280;
  const height = window.visualViewport?.height ?? window.innerHeight ?? 720;
  const coarseMedia =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(pointer: coarse)').matches ||
        window.matchMedia('(hover: none)').matches
      : false;
  const maxTouchPoints =
    typeof navigator !== 'undefined' ? navigator.maxTouchPoints ?? 0 : 0;
  const isCoarsePointer = coarseMedia || maxTouchPoints > 0;
  return evaluateMobileViewport(width, height, isCoarsePointer);
}

/**
 * 决定局内是否启用手机触控虚拟手柄：
 * - 'on'：始终启用（方便桌面端或外接显示器调试预览）；
 * - 'off'：始终关闭（方便平板外接键鼠游玩）；
 * - 'auto'：在触控屏、竖屏手机或紧凑横屏手机下自动开启。
 */
export function resolveTouchControlsActive(
  mode: TouchControlsMode | undefined,
  viewport: MobileViewportInfo,
): boolean {
  if (mode === 'on') return true;
  if (mode === 'off') return false;
  return viewport.isMobileLayout;
}

export function useMobileViewport(): MobileViewportInfo {
  const [info, setInfo] = useState<MobileViewportInfo>(() =>
    readCurrentMobileViewport(),
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sync = (): void => {
      const next = readCurrentMobileViewport();
      setInfo((prev) =>
        prev.width === next.width &&
        prev.height === next.height &&
        prev.isCoarsePointer === next.isCoarsePointer &&
        prev.isMobileLayout === next.isMobileLayout
          ? prev
          : next,
      );
    };

    sync();
    window.addEventListener('resize', sync);
    window.addEventListener('orientationchange', sync);
    window.visualViewport?.addEventListener('resize', sync);

    const mediaQuery =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(pointer: coarse)')
        : null;
    mediaQuery?.addEventListener?.('change', sync);

    return () => {
      window.removeEventListener('resize', sync);
      window.removeEventListener('orientationchange', sync);
      window.visualViewport?.removeEventListener('resize', sync);
      mediaQuery?.removeEventListener?.('change', sync);
    };
  }, []);

  return info;
}

/** 安全触发移动端轻触觉震动反馈（不支持时静默忽略） */
export function triggerHapticPulse(durationMs = 10): void {
  if (typeof navigator === 'undefined') return;
  try {
    if (typeof navigator.vibrate === 'function') {
      navigator.vibrate(durationMs);
    }
  } catch {
    // 忽略无震动权限环境
  }
}
