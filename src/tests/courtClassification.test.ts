import { describe, expect, it } from 'vitest';
import {
  COURT_HALF_LENGTH,
  COURT_HALF_WIDTH,
  NET_CENTER_HEIGHT,
  NET_HALF_WIDTH,
  NET_SIDE_HEIGHT,
  NVZ_DEPTH,
  getNetHeightAtX,
} from '../config/courtConfig';
import { classifyCourtPoint } from '../physics/ballPhysics';

describe('球场尺寸与分区判定', () => {
  it('球网高度从中央 0.8636m 平滑插值到两端 0.9144m', () => {
    expect(getNetHeightAtX(0)).toBeCloseTo(NET_CENTER_HEIGHT, 6);
    expect(getNetHeightAtX(NET_HALF_WIDTH)).toBeCloseTo(NET_SIDE_HEIGHT, 6);
    expect(getNetHeightAtX(-NET_HALF_WIDTH)).toBeCloseTo(NET_SIDE_HEIGHT, 6);
    expect(getNetHeightAtX(1.5)).toBeGreaterThan(NET_CENTER_HEIGHT);
    expect(getNetHeightAtX(1.5)).toBeLessThan(NET_SIDE_HEIGHT);
  });

  it('正确区分界内、Kitchen 非截击区、压线与出界', () => {
    expect(classifyCourtPoint(0, -4.5)).toBe('in_opponent');
    expect(classifyCourtPoint(0, -1.2)).toBe('kitchen_opponent');
    expect(classifyCourtPoint(0, 1.2)).toBe('kitchen_player');
    expect(classifyCourtPoint(0, 4.5)).toBe('in_player');

    // 边线与底线压线属于界内
    expect(classifyCourtPoint(COURT_HALF_WIDTH, -4.0)).toBe('in_opponent');
    expect(classifyCourtPoint(-2.0, -COURT_HALF_LENGTH)).toBe('in_opponent');

    // Kitchen 线归属非截击区
    expect(classifyCourtPoint(0, -NVZ_DEPTH)).toBe('kitchen_opponent');

    // 明显越界
    expect(classifyCourtPoint(COURT_HALF_WIDTH + 0.15, -3.0)).toBe('out');
    expect(classifyCourtPoint(0, -COURT_HALF_LENGTH - 0.15)).toBe('out');
  });
});
