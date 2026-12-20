import { ArenaThemeId, ContactZone, ShotType, TimingQuality } from '../types/gameTypes';

/**
 * 纯 Web Audio API 程序化声学与竞技电音引擎（零外部音频文件依赖）
 * - 自动在首次键鼠交互时解锁 AudioContext
 * - 支持赛场物理音效、大厂级 UI 微交互音效、VS 碰撞演出音效及大厅运动合成器氛围 BGM
 * - 在无浏览器音频上下文的单元测试环境下安全空操作
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private masterVolume = 0.78;
  private uiSfxEnabled = true;
  private bgmEnabled = true;
  private bgmVolume = 0.42;
  private menuBgmActive = false;
  private matchBgmActive = false;
  private arenaBgmTheme: ArenaThemeId = 'sunshine_coast';
  private climaxMode = false;
  private bgmIntervalId: ReturnType<typeof setInterval> | null = null;
  private bgmIntervalMs = 240;
  private bgmStep = 0;

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    this.syncMasterGain();
    if (muted) {
      this.stopBgmLoop();
    } else if ((this.menuBgmActive || this.matchBgmActive) && this.bgmEnabled) {
      this.ensureBgmLoop();
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public setMasterVolume(vol: number): void {
    this.masterVolume = Math.max(0, Math.min(1, vol));
    this.syncMasterGain();
  }

  public getMasterVolume(): number {
    return this.masterVolume;
  }

  public setUiSfxEnabled(enabled: boolean): void {
    this.uiSfxEnabled = enabled;
  }

  public setBgmEnabled(enabled: boolean): void {
    this.bgmEnabled = enabled;
    if (!enabled) {
      this.stopBgmLoop();
    } else if ((this.menuBgmActive || this.matchBgmActive) && !this.muted) {
      this.ensureBgmLoop();
    }
  }

  public setBgmVolume(vol: number): void {
    this.bgmVolume = Math.max(0, Math.min(1, vol));
  }

  /** 控制大厅/选人菜单轻电音运动律动 BGM 激活状态 */
  public setMenuBgmActive(active: boolean): void {
    this.menuBgmActive = active;
    if (active) {
      this.matchBgmActive = false;
      this.climaxMode = false;
    }
    this.refreshBgmLoop();
  }

  /** 控制对局内四座主题体育馆专属动感配乐与赛点/多拍胶着加速模式 */
  public setMatchBgmState(
    active: boolean,
    arena: ArenaThemeId,
    climax = false,
  ): void {
    const changed =
      this.matchBgmActive !== active ||
      this.arenaBgmTheme !== arena ||
      this.climaxMode !== climax;
    this.matchBgmActive = active;
    this.arenaBgmTheme = arena;
    this.climaxMode = climax;
    if (active) {
      this.menuBgmActive = false;
    }
    if (changed) {
      this.refreshBgmLoop();
    }
  }

  private refreshBgmLoop(): void {
    const shouldPlay = (this.menuBgmActive || this.matchBgmActive) && this.bgmEnabled && !this.muted;
    if (!shouldPlay) {
      this.stopBgmLoop();
      return;
    }
    const targetMs = this.matchBgmActive
      ? this.climaxMode
        ? 162
        : 196
      : 235;
    if (this.bgmIntervalId !== null && this.bgmIntervalMs !== targetMs) {
      this.stopBgmLoop();
    }
    this.bgmIntervalMs = targetMs;
    this.ensureBgmLoop();
  }

  private syncMasterGain(): void {
    if (this.masterGain && this.ctx) {
      const target = this.muted ? 0 : this.masterVolume * 0.85;
      this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.015);
    }
  }

  /** 在用户交互时懒初始化并恢复挂起的 AudioContext */
  public unlock(): void {
    const ctx = this.ensureContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx
        .resume()
        .then(() => {
          if ((this.menuBgmActive || this.matchBgmActive) && this.bgmEnabled && !this.muted) {
            this.ensureBgmLoop();
          }
        })
        .catch(() => {});
    } else if (ctx && (this.menuBgmActive || this.matchBgmActive) && this.bgmEnabled && !this.muted) {
      this.ensureBgmLoop();
    }
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!Ctor) return null;
      try {
        this.ctx = new Ctor();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.muted ? 0 : this.masterVolume * 0.85;
        this.masterGain.connect(this.ctx.destination);
      } catch {
        this.ctx = null;
        return null;
      }
    }
    return this.ctx;
  }

  private ensureBgmLoop(): void {
    if (typeof window === 'undefined') return;
    if (this.bgmIntervalId !== null) return;

    const menuArp = [
      261.63, 329.63, 392.0, 493.88, 523.25, 392.0, 329.63, 293.66,
      220.0, 261.63, 329.63, 440.0, 392.0, 329.63, 293.66, 246.94,
    ];
    const arenaScales: Record<ArenaThemeId, { lead: number[]; bass: number[]; wave: OscillatorType }> = {
      sunshine_coast: {
        // 阳光海滨：明快热带大调跳动旋律
        lead: [523.25, 0, 659.25, 587.33, 783.99, 0, 659.25, 523.25, 587.33, 659.25, 783.99, 880.0, 783.99, 0, 659.25, 587.33],
        bass: [130.81, 164.81, 146.83, 196.0],
        wave: 'triangle',
      },
      bamboo_courtyard: {
        // 国潮竹韵：清雅东方五声羽调弹拨律动
        lead: [440.0, 523.25, 587.33, 0, 659.25, 587.33, 523.25, 440.0, 392.0, 440.0, 523.25, 659.25, 783.99, 0, 659.25, 523.25],
        bass: [110.0, 146.83, 130.81, 164.81],
        wave: 'sine',
      },
      crimson_arena: {
        // 炽阳红土大满贯：激昂铜管号角推进感
        lead: [392.0, 392.0, 493.88, 587.33, 659.25, 0, 587.33, 493.88, 440.0, 523.25, 587.33, 659.25, 783.99, 783.99, 659.25, 587.33],
        bass: [98.0, 110.0, 130.81, 146.83],
        wave: 'triangle',
      },
      cyber_rooftop: {
        // 星霓引力天台：高能赛博电音脉冲
        lead: [329.63, 440.0, 493.88, 659.25, 587.33, 493.88, 440.0, 392.0, 329.63, 493.88, 587.33, 783.99, 659.25, 587.33, 493.88, 440.0],
        bass: [82.41, 98.0, 110.0, 123.47],
        wave: 'sawtooth',
      },
    };
    const menuBass = [130.81, 110.0, 87.31, 98.0];

    this.bgmIntervalId = setInterval(() => {
      if ((!this.menuBgmActive && !this.matchBgmActive) || !this.bgmEnabled || this.muted) return;
      const r = this.ready();
      if (!r) return;
      const { ctx, out, t } = r;
      const step = this.bgmStep % 16;

      if (this.matchBgmActive) {
        const theme = arenaScales[this.arenaBgmTheme] ?? arenaScales.sunshine_coast;
        // 局内配乐保持干净底层音量，不抢夺击球清脆声效；赛点/高潮时提亮节拍
        const amp = this.bgmVolume * (this.climaxMode ? 0.115 : 0.082);
        if (amp > 0.002) {
          const note = theme.lead[step];
          if (note > 0) {
            const octaveBoost = this.climaxMode && step % 4 === 0 ? 1.0 : 1.0;
            this.playTone(ctx, out, t, note * octaveBoost, note * 1.003, 0.15, theme.wave, amp * 0.72);
          }
          if (step % 4 === 0) {
            const bass = theme.bass[Math.floor(step / 4) % theme.bass.length];
            this.playTone(ctx, out, t, bass, bass * 0.985, 0.3, 'sine', amp * 1.45);
            // 轻柔运动底鼓
            this.playTone(ctx, out, t, 130, 48, 0.085, 'sine', amp * 1.35);
          }
          if (step % 4 === 2) {
            // 赛场律动拍手/轻军鼓
            this.playFilteredNoise(ctx, out, t, this.climaxMode ? 2600 : 3800, 2.2, 0.045, amp * (this.climaxMode ? 0.95 : 0.45));
          }
          if (this.climaxMode && step % 2 === 1) {
            this.playFilteredNoise(ctx, out, t, 5600, 3.8, 0.025, amp * 0.5);
          }
        }
      } else {
        const amp = this.bgmVolume * 0.135;
        if (amp > 0.002) {
          const note = menuArp[step];
          this.playTone(ctx, out, t, note, note * 1.002, 0.19, 'triangle', amp);
          if (step % 4 === 0) {
            const bass = menuBass[Math.floor(step / 4) % menuBass.length];
            this.playTone(ctx, out, t, bass, bass * 0.99, 0.42, 'sine', amp * 1.35);
          }
          if (step % 2 === 1) {
            this.playFilteredNoise(ctx, out, t, 4600, 3.6, 0.03, amp * 0.35);
          }
        }
      }
      this.bgmStep = (this.bgmStep + 1) % 64;
    }, this.bgmIntervalMs);
  }

  private stopBgmLoop(): void {
    if (this.bgmIntervalId !== null) {
      clearInterval(this.bgmIntervalId);
      this.bgmIntervalId = null;
    }
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer) return this.noiseBuffer;
    const len = Math.floor(ctx.sampleRate * 0.25);
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  private ready(): { ctx: AudioContext; out: GainNode; t: number } | null {
    if (this.muted) return null;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || ctx.state !== 'running') return null;
    return { ctx, out: this.masterGain, t: ctx.currentTime };
  }

  private playTone(
    ctx: AudioContext,
    out: GainNode,
    startTime: number,
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType,
    peakGain: number,
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(40, freqStart), startTime);
    osc.frequency.exponentialRampToValueAtTime(
      Math.max(40, freqEnd),
      startTime + duration,
    );

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(Math.max(0.0002, peakGain), startTime + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    gain.connect(out);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.01);
  }

  private playFilteredNoise(
    ctx: AudioContext,
    out: GainNode,
    startTime: number,
    centerFreq: number,
    q: number,
    duration: number,
    peakGain: number,
  ): void {
    const src = ctx.createBufferSource();
    src.buffer = this.getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(centerFreq, startTime);
    filter.Q.setValueAtTime(q, startTime);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(Math.max(0.0002, peakGain), startTime + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(out);
    src.start(startTime);
    src.stop(startTime + duration + 0.01);
  }

  /** 大厂级 UI 悬停晶格微音 */
  public playUiHover(): void {
    if (!this.uiSfxEnabled) return;
    const r = this.ready();
    if (!r) return;
    const { ctx, out, t } = r;
    this.playTone(ctx, out, t, 980, 1240, 0.032, 'sine', 0.045);
  }

  /** 大厂级 UI 确认点击脉冲音 */
  public playUiClick(): void {
    if (!this.uiSfxEnabled) return;
    const r = this.ready();
    if (!r) return;
    const { ctx, out, t } = r;
    this.playTone(ctx, out, t, 640, 960, 0.06, 'triangle', 0.11);
    this.playTone(ctx, out, t + 0.02, 1280, 1520, 0.05, 'sine', 0.07);
  }

  /** UI 返回/收起柔和落音 */
  public playUiBack(): void {
    if (!this.uiSfxEnabled) return;
    const r = this.ready();
    if (!r) return;
    const { ctx, out, t } = r;
    this.playTone(ctx, out, t, 520, 320, 0.065, 'sine', 0.09);
  }

  /** 标题画面 Press Start 启动震撼和弦 */
  public playTitleStart(): void {
    this.unlock();
    const r = this.ready();
    if (!r) return;
    const { ctx, out, t } = r;
    const chord = [261.63, 392.0, 523.25, 659.25, 1046.5];
    chord.forEach((freq, idx) => {
      this.playTone(
        ctx,
        out,
        t + idx * 0.045,
        freq * 0.98,
        freq,
        0.34,
        idx === 0 ? 'sawtooth' : 'triangle',
        idx === 0 ? 0.14 : 0.16,
      );
    });
  }

  /** 赛前 VS 宿命碰撞重低音与金属冲击音 */
  public playVsClash(): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, out, t } = r;
    this.playTone(ctx, out, t, 180, 46, 0.34, 'sawtooth', 0.32);
    this.playTone(ctx, out, t + 0.04, 440, 880, 0.24, 'triangle', 0.22);
    this.playFilteredNoise(ctx, out, t, 1850, 1.3, 0.16, 0.28);
  }

  /** 成就勋章解锁高光琶音 */
  public playAchievementUnlock(): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, out, t } = r;
    const arp = [587.33, 783.99, 987.77, 1174.66];
    arp.forEach((f, idx) => {
      this.playTone(ctx, out, t + idx * 0.06, f, f, 0.22, 'sine', 0.17);
    });
  }

  /** 匹克球聚合物拍面击球 POP 声，按球型/时机/命中区动态分化 */
  public playPaddleHit(
    shotType: ShotType,
    timing: TimingQuality,
    contactZone: ContactZone | undefined,
    speedMps: number,
  ): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, out, t } = r;
    const speedFactor = Math.min(1.2, Math.max(0.45, speedMps / 18));

    if (contactZone === 'red') {
      this.playTone(ctx, out, t, 220, 95, 0.075, 'sawtooth', 0.16);
      this.playFilteredNoise(ctx, out, t, 620, 1.4, 0.06, 0.18);
      return;
    }

    if (shotType === 'smash') {
      this.playTone(ctx, out, t, 540, 110, 0.11, 'triangle', 0.42);
      this.playTone(ctx, out, t, 210, 75, 0.13, 'sine', 0.36);
      this.playFilteredNoise(ctx, out, t, 2100, 1.2, 0.075, 0.38);
    } else if (shotType === 'dink') {
      this.playTone(ctx, out, t, 360, 210, 0.055, 'sine', 0.2);
      this.playFilteredNoise(ctx, out, t, 2600, 2.2, 0.05, 0.14);
    } else if (shotType === 'overdrive') {
      this.playTone(ctx, out, t, 680, 95, 0.16, 'sawtooth', 0.45);
      this.playTone(ctx, out, t, 180, 48, 0.19, 'sine', 0.48);
      this.playTone(ctx, out, t + 0.015, 1240, 1760, 0.12, 'triangle', 0.22);
      this.playFilteredNoise(ctx, out, t, 2200, 1.4, 0.11, 0.35);
    } else if (shotType === 'curve') {
      this.playTone(ctx, out, t, 540, 920, 0.095, 'sine', 0.28);
      this.playFilteredNoise(ctx, out, t, 2850, 2.8, 0.075, 0.24);
    } else if (shotType === 'lob') {
      this.playTone(ctx, out, t, 320, 620, 0.095, 'triangle', 0.24);
      this.playFilteredNoise(ctx, out, t, 1750, 1.6, 0.07, 0.18);
    } else if (shotType === 'serve') {
      this.playTone(ctx, out, t, 460, 170, 0.075, 'triangle', 0.3);
      this.playFilteredNoise(ctx, out, t, 1450, 1.8, 0.055, 0.22);
    } else {
      const basePitch = 420 + speedFactor * 120;
      this.playTone(ctx, out, t, basePitch, 155, 0.08, 'triangle', 0.32 * speedFactor);
      this.playFilteredNoise(ctx, out, t, 1650, 1.9, 0.05, 0.26 * speedFactor);
    }

    if (timing === 'PERFECT') {
      this.playTone(ctx, out, t + 0.004, 1360, 1780, 0.085, 'sine', 0.16);
      this.playTone(ctx, out, t + 0.012, 920, 1280, 0.07, 'triangle', 0.12);
    }
  }

  /** 大招拉近慢动作瞬间能量爆发与重低音轰鸣 */
  public playUltimateCutIn(): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, out, t } = r;
    this.playTone(ctx, out, t, 150, 44, 0.52, 'sine', 0.42);
    this.playTone(ctx, out, t, 280, 880, 0.34, 'sawtooth', 0.18);
    this.playTone(ctx, out, t + 0.12, 660, 1320, 0.36, 'triangle', 0.24);
    this.playFilteredNoise(ctx, out, t, 1600, 1.1, 0.28, 0.28);
  }

  /** 球鞋在硬地赛场急停变向的真实摩擦吱声 */
  public playShoeSqueak(): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, out, t } = r;
    this.playTone(ctx, out, t, 2250, 2950, 0.048, 'sine', 0.045);
    this.playFilteredNoise(ctx, out, t, 3100, 4.5, 0.042, 0.055);
  }

  /** 观众席随好球或胜局爆发的环绕欢呼喝彩声浪 */
  public playCrowdCheer(big = false): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, out, t } = r;
    const dur = big ? 0.55 : 0.28;
    const gain = big ? 0.22 : 0.12;
    this.playFilteredNoise(ctx, out, t, 1150, 0.9, dur, gain);
    this.playFilteredNoise(ctx, out, t + 0.05, 1950, 1.4, dur * 0.85, gain * 0.72);
    if (big) {
      [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, idx) => {
        this.playTone(ctx, out, t + idx * 0.065, f, f * 1.01, 0.32, 'triangle', 0.16);
      });
    }
  }

  /** 多孔塑料球弹地空心“笃”声 */
  public playBounce(speedMps: number, isKitchen: boolean): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, out, t } = r;
    const amp = Math.min(0.28, Math.max(0.06, (speedMps / 16) * 0.24));
    const startFreq = isKitchen ? 310 : 275;
    this.playTone(ctx, out, t, startFreq, 130, 0.045, 'sine', amp);
    this.playFilteredNoise(ctx, out, t, 1100, 2.5, 0.025, amp * 0.45);
  }

  /** 撞网/擦网声 */
  public playNetHit(isTapeClip: boolean): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, out, t } = r;
    if (isTapeClip) {
      this.playTone(ctx, out, t, 680, 420, 0.07, 'sine', 0.18);
      this.playFilteredNoise(ctx, out, t, 2400, 3.0, 0.05, 0.16);
    } else {
      this.playTone(ctx, out, t, 145, 70, 0.11, 'triangle', 0.26);
      this.playFilteredNoise(ctx, out, t, 480, 1.2, 0.12, 0.22);
    }
  }

  /** 挥拍进入击球窗口时的轻柔风声 */
  public playSwingWhoosh(isRight: boolean): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, out, t } = r;
    this.playFilteredNoise(ctx, out, t, isRight ? 950 : 720, 1.5, 0.085, 0.09);
  }

  /** 按取消键收拍取消蓄力时的轻柔收音 */
  public playCancelCharge(): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, out, t } = r;
    this.playTone(ctx, out, t, 300, 180, 0.045, 'sine', 0.09);
  }

  /** 空格起跳轻快上扬声 */
  public playJump(): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, out, t } = r;
    this.playTone(ctx, out, t, 180, 360, 0.085, 'sine', 0.12);
  }

  /** 球鞋轻柔落地声 */
  public playLand(): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, out, t } = r;
    this.playTone(ctx, out, t, 120, 62, 0.05, 'triangle', 0.11);
  }

  /** 按 F 破界超频绝技觉醒上膛音效 */
  public playOverdriveArm(): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, out, t } = r;
    this.playTone(ctx, out, t, 330, 660, 0.14, 'triangle', 0.2);
    this.playTone(ctx, out, t + 0.07, 660, 1320, 0.18, 'sine', 0.24);
  }

  /** 进入心流感知（Flow Shift）专注低频脉动音 */
  public playFlowEnter(): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, out, t } = r;
    this.playTone(ctx, out, t, 260, 115, 0.16, 'sine', 0.22);
  }

  /** 鱼跃飞扑极速风声 */
  public playDiveWhoosh(): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, out, t } = r;
    this.playTone(ctx, out, t, 240, 480, 0.12, 'sine', 0.16);
    this.playFilteredNoise(ctx, out, t, 1250, 1.4, 0.14, 0.2);
  }

  /** 完美卸力弹反（Perfect Parry）清脆金属共鸣声 */
  public playParryClang(): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, out, t } = r;
    this.playTone(ctx, out, t, 1180, 1760, 0.14, 'sine', 0.28);
    this.playTone(ctx, out, t + 0.02, 880, 1320, 0.16, 'triangle', 0.22);
  }

  /** 定力护盾破碎声 */
  public playGuardBreak(): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, out, t } = r;
    this.playTone(ctx, out, t, 420, 75, 0.22, 'sawtooth', 0.34);
    this.playFilteredNoise(ctx, out, t, 1900, 1.1, 0.2, 0.32);
  }

  /** 单分结束提示音 */
  public playPointResult(playerWon: boolean): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, out, t } = r;
    if (playerWon) {
      this.playTone(ctx, out, t, 587.33, 587.33, 0.11, 'sine', 0.18);
      this.playTone(ctx, out, t + 0.09, 880, 880, 0.18, 'sine', 0.2);
    } else {
      this.playTone(ctx, out, t, 392, 349.23, 0.12, 'triangle', 0.15);
      this.playTone(ctx, out, t + 0.1, 293.66, 261.63, 0.18, 'triangle', 0.16);
    }
  }

  /** 整局胜负提示和弦 */
  public playMatchResult(playerWon: boolean): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, out, t } = r;
    if (playerWon) {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((f, idx) => {
        this.playTone(ctx, out, t + idx * 0.09, f, f, 0.24, 'triangle', 0.22);
      });
    } else {
      const notes = [392, 349.23, 293.66];
      notes.forEach((f, idx) => {
        this.playTone(ctx, out, t + idx * 0.12, f, f * 0.96, 0.26, 'triangle', 0.18);
      });
    }
  }

  public dispose(): void {
    this.stopBgmLoop();
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
      this.masterGain = null;
      this.noiseBuffer = null;
    }
  }
}
