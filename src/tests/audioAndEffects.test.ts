import * as THREE from 'three';
import { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { SoundEngine } from '../audio/soundEngine';
import { CameraController } from '../render/cameraController';
import { getShotTrailStyle } from '../render/effectsRenderer';
import {
  buildNormalizedCharacterAsset,
  buildNormalizedPaddleAsset,
} from '../render/gltfModelAdapter';

describe('P2-A 音效引擎、球路拖尾与镜头震动复位', () => {
  it('SoundEngine 在无浏览器音频上下文下可安全静音切换与触发全部音效而不抛错', () => {
    const sound = new SoundEngine();
    expect(sound.isMuted()).toBe(false);
    expect(sound.toggleMute()).toBe(true);
    expect(sound.isMuted()).toBe(true);
    sound.setMuted(false);
    expect(sound.isMuted()).toBe(false);

    expect(() => {
      sound.unlock();
      sound.playPaddleHit('drive', 'PERFECT', 'green', 18);
      sound.playPaddleHit('dink', 'GOOD', 'green', 7);
      sound.playPaddleHit('lob', 'GOOD', 'green', 12);
      sound.playPaddleHit('smash', 'PERFECT', 'green', 24);
      sound.playPaddleHit('drive', 'LATE', 'red', 10);
      sound.playBounce(9.5, true);
      sound.playNetHit(true);
      sound.playNetHit(false);
      sound.playSwingWhoosh(false);
      sound.playCancelCharge();
      sound.playJump();
      sound.playLand();
      sound.playPointResult(true);
      sound.playMatchResult(false);
      sound.dispose();
    }).not.toThrow();
  });

  it('getShotTrailStyle 为不同球型、完美时机与红圈失位输出明显区分的丝带颜色与宽度', () => {
    const drivePerfect = getShotTrailStyle('drive', 'PERFECT', 'green');
    const driveGood = getShotTrailStyle('drive', 'GOOD', 'green');
    const smash = getShotTrailStyle('smash', 'PERFECT', 'green');
    const dink = getShotTrailStyle('dink', 'GOOD', 'green');
    const lob = getShotTrailStyle('lob', 'GOOD', 'green');
    const red = getShotTrailStyle('drive', 'LATE', 'red');

    expect(smash.width).toBeGreaterThan(driveGood.width);
    expect(drivePerfect.width).toBeGreaterThan(driveGood.width);
    expect(red.width).toBeLessThan(dink.width);

    const uniqueColors = new Set([
      drivePerfect.color,
      driveGood.color,
      smash.color,
      dink.color,
      lob.color,
      red.color,
    ]);
    expect(uniqueColors.size).toBe(6);
  });

  it('CameraController 触发镜头微震期间不偏移基准移动朝向，震动结束后精确归位', () => {
    const cam = new CameraController(16 / 9);
    const basePos = cam.camera.position.clone();
    const baseBasis = cam.getBasisXZ();

    cam.triggerShake(0.1, 0.12);
    cam.update(0.03);

    // 震动中：相机位置发生偏移，但基准 XZ 朝向纹丝不动
    const midDist = cam.camera.position.distanceTo(basePos);
    expect(midDist).toBeGreaterThan(0.005);
    const midBasis = cam.getBasisXZ();
    expect(Math.abs(midBasis.forwardXZ.x - baseBasis.forwardXZ.x)).toBeLessThan(1e-9);
    expect(Math.abs(midBasis.forwardXZ.z - baseBasis.forwardXZ.z)).toBeLessThan(1e-9);
    expect(Math.abs(midBasis.rightXZ.x - baseBasis.rightXZ.x)).toBeLessThan(1e-9);

    // 震动结束：位置精确回归基准坐标
    cam.update(0.15);
    expect(cam.camera.position.distanceTo(basePos)).toBeLessThan(1e-6);
  });

  it('GLB 模型适配器可将任意比例与偏移的外部角色/球拍网格自动归一化至标准尺寸并脚底贴地', () => {
    // 模拟 Mixamo 厘米单位（高 172，脚底偏在 y = -86）的导出场景
    const rawScene = new THREE.Group();
    const dummyMesh = new THREE.Mesh(
      new THREE.BoxGeometry(60, 172, 40),
      new THREE.MeshStandardMaterial({ metalness: 0.85, roughness: 0.1 }),
    );
    dummyMesh.position.set(12, 0, -8); // y 范围 [-86, +86]
    rawScene.add(dummyMesh);

    const mockGltf = {
      scene: rawScene,
      scenes: [rawScene],
      animations: [],
      cameras: [],
      asset: {},
      parser: {} as GLTF['parser'],
      userData: {},
    } as GLTF;

    const normalized = buildNormalizedCharacterAsset(mockGltf, 1.38);
    normalized.wrapper.updateMatrixWorld(true);
    const finalBox = new THREE.Box3().setFromObject(normalized.wrapper);
    const finalSize = new THREE.Vector3();
    finalBox.getSize(finalSize);

    expect(finalSize.y).toBeCloseTo(1.38, 3);
    expect(finalBox.min.y).toBeCloseTo(0, 3);
    expect((dummyMesh.material as THREE.MeshStandardMaterial).metalness).toBeLessThanOrEqual(0.18);

    // 测试球拍归一化至 0.40m
    const paddleScene = new THREE.Group();
    paddleScene.add(new THREE.Mesh(new THREE.BoxGeometry(20, 42, 4)));
    const paddleGroup = buildNormalizedPaddleAsset(
      { ...mockGltf, scene: paddleScene } as GLTF,
      0.4,
    );
    paddleGroup.updateMatrixWorld(true);
    const pSize = new THREE.Vector3();
    new THREE.Box3().setFromObject(paddleGroup).getSize(pSize);
    expect(Math.max(pSize.x, pSize.y, pSize.z)).toBeCloseTo(0.4, 3);
  });
});
