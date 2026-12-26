/**
 * 真实麻将实录采样音效引擎（基于 19 个 CC0 公共领域真麻将录音 + Web Audio AudioBuffer 零延迟混音）
 *
 * 素材清单（位于 public/sfx/，总大小约 155KB，全部 CC0 实录与高质量配套音）：
 * - tile_01..08.ogg : 8 个同房间同麦克风实录落牌「啪！」变体（随机不重复轮播，自然不机械）
 * - draw_01..03.ogg : 3 个实录摸牌/理牌「咔嗒」变体
 * - pong.ogg        : 实录碰牌重拍桌面
 * - kong.ogg        : 实录开杠重手拍桌
 * - shuffle.ogg     : 实录麻将桌洗牌「哗啦啦啪啪」
 * - wall_rise.ogg   : 实录牌面摩擦台呢声
 * - dice.ogg        : 实录骰子落桌声
 * - win.ogg / ting.ogg / deadwall.ogg : 雅致国风胡牌/玉磬/流局落败提示音
 */

const SFX_FILES = [
  'tile_01',
  'tile_02',
  'tile_03',
  'tile_04',
  'tile_05',
  'tile_06',
  'tile_07',
  'tile_08',
  'draw_01',
  'draw_02',
  'draw_03',
  'pong',
  'kong',
  'shuffle',
  'wall_rise',
  'dice',
  'win',
  'ting',
  'deadwall',
] as const;

type SfxKey = (typeof SFX_FILES)[number];

const TILE_KEYS: readonly SfxKey[] = [
  'tile_01',
  'tile_02',
  'tile_03',
  'tile_04',
  'tile_05',
  'tile_06',
  'tile_07',
  'tile_08',
];

const DRAW_KEYS: readonly SfxKey[] = ['draw_01', 'draw_02', 'draw_03'];

class SoundManager {
  private ctx: AudioContext | null = null;
  private buffers = new Map<SfxKey, AudioBuffer>();
  private loading = false;
  private lastTileIdx = -1;
  private lastDrawIdx = -1;
  public muted = false;

  constructor() {
    if (typeof window !== 'undefined') {
      // 首次用户交互时自动预热 AudioContext 并预加载全部真实录音采样
      const unlock = () => {
        this.preload();
        window.removeEventListener('pointerdown', unlock);
        window.removeEventListener('keydown', unlock);
      };
      window.addEventListener('pointerdown', unlock, { passive: true });
      window.addEventListener('keydown', unlock, { passive: true });
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (!this.loading && this.buffers.size === 0) {
      this.preload();
    }
    return this.ctx;
  }

  /** 并发预加载全部 19 个真实麻将实录采样到内存 AudioBuffer（零延迟、支持任意重叠连击） */
  public preload() {
    if (this.loading || typeof window === 'undefined') return;
    const ctx = this.ctx ?? (() => {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      return this.ctx;
    })();
    if (!ctx) return;

    this.loading = true;
    for (const key of SFX_FILES) {
      fetch(`/sfx/${key}.ogg`)
        .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error(`HTTP ${res.status}`))))
        .then((ab) => ctx.decodeAudioData(ab))
        .then((decoded) => {
          this.buffers.set(key, decoded);
        })
        .catch(() => {
          // 单个失败不阻断其他采样
        });
    }
  }

  private pickTileKey(): SfxKey {
    let idx = Math.floor(Math.random() * TILE_KEYS.length);
    if (idx === this.lastTileIdx) {
      idx = (idx + 1 + Math.floor(Math.random() * (TILE_KEYS.length - 1))) % TILE_KEYS.length;
    }
    this.lastTileIdx = idx;
    return TILE_KEYS[idx];
  }

  private pickDrawKey(): SfxKey {
    let idx = Math.floor(Math.random() * DRAW_KEYS.length);
    if (idx === this.lastDrawIdx) {
      idx = (idx + 1) % DRAW_KEYS.length;
    }
    this.lastDrawIdx = idx;
    return DRAW_KEYS[idx];
  }

  /**
   * 播放一个真实录音采样（支持延迟、音量、语速微调、起始偏移与裁剪淡出）
   */
  private playSample(
    key: SfxKey,
    opts?: {
      volume?: number;
      rate?: number;
      delay?: number;
      offset?: number;
      maxDuration?: number;
    }
  ) {
    if (this.muted || typeof window === 'undefined') return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const volume = opts?.volume ?? 0.9;
    const rate = opts?.rate ?? 1.0;
    const delay = opts?.delay ?? 0;
    const offset = opts?.offset ?? 0;

    const buf = this.buffers.get(key);
    if (!buf) {
      // 首次极早期还没解码完时的兜底：直接用原生 HTMLAudioElement 播放真实录音，绝不回退电子音！
      const playFallback = () => {
        if (this.muted) return;
        const audio = new Audio(`/sfx/${key}.ogg`);
        audio.volume = Math.min(1, Math.max(0, volume));
        audio.playbackRate = Math.min(2, Math.max(0.5, rate));
        audio.play().catch(() => {});
      };
      if (delay > 0) window.setTimeout(playFallback, Math.round(delay * 1000));
      else playFallback();
      return;
    }

    const now = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.setValueAtTime(rate, now);

    const gain = ctx.createGain();
    const availDur = Math.max(0.02, (buf.duration - offset) / rate);
    const playDur = opts?.maxDuration ? Math.min(availDur, opts.maxDuration) : availDur;

    gain.gain.setValueAtTime(volume, now);
    if (opts?.maxDuration && playDur < availDur) {
      const fadeStart = now + Math.max(0.02, playDur - 0.12);
      gain.gain.setValueAtTime(volume, fadeStart);
      gain.gain.exponentialRampToValueAtTime(0.001, now + playDur);
    }

    src.connect(gain);
    gain.connect(ctx.destination);
    src.start(now, offset, playDur * rate);
  }

  /** 极简低频实木堂鼓托底（仅用于大牌炸弹/王炸/×倍率重击叠在真实麻将录音之下增厚震撼感） */
  private playSubDrum(strength = 0.22, delay = 0, startFreq = 115) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.34);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(strength, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.38);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.42);
  }

  // ==================== 对外游戏事件音效接口 ====================

  /** 真实麻将出牌/落牌「啪！」（selected=true 为玩家手拍，false 为 AI 出牌/轻触） */
  playTileClick(selected = true) {
    if (selected) {
      this.playSample(this.pickTileKey(), {
        volume: 1.0,
        rate: 0.97 + Math.random() * 0.06,
      });
    } else {
      this.playSample(Math.random() < 0.7 ? this.pickTileKey() : this.pickDrawKey(), {
        volume: 0.62,
        rate: 0.96 + Math.random() * 0.08,
      });
    }
  }

  /** 真实麻将桌洗牌/砌牌「哗啦啦啪啪」 */
  playSwapShuffle() {
    this.playSample('shuffle', {
      volume: 0.82,
      rate: 1.04,
      offset: 0.05,
      maxDuration: 0.95,
    });
    this.playSample('wall_rise', { volume: 0.55, delay: 0.02 });
  }

  /** 算分连击：单张麻将点算（真麻将清脆轻叩「哒哒哒」，随连击微升音调） */
  playChipsPop(comboIdx: number) {
    const rate = Math.min(1.36, 0.96 + comboIdx * 0.022);
    this.playSample(this.pickDrawKey(), {
      volume: 0.76,
      rate,
    });
  }

  /** 算分连击：+倍率（真麻将碰拍「啪！」+ 轻玉磬点亮） */
  playMultAdd(comboIdx: number) {
    const rate = Math.min(1.28, 0.98 + comboIdx * 0.018);
    this.playSample('pong', { volume: 0.85, rate });
    this.playSample('ting', { volume: 0.28, rate: Math.min(1.4, 1.0 + comboIdx * 0.025), delay: 0.02 });
  }

  /** 兼容旧调用 */
  playScoreTick(stepIndex: number) {
    this.playChipsPop(stepIndex);
  }

  /** 算分连击：×倍率暴击（真麻将开杠重拍「啪！」+ 沉厚鼓底 + 清脆玉鸣） */
  playMultBurst(comboIdx = 0) {
    const rate = Math.min(1.22, 0.98 + comboIdx * 0.015);
    this.playSample('kong', { volume: 1.0, rate });
    this.playSubDrum(0.24, 0.008, 122);
    this.playSample('ting', { volume: 0.45, rate: Math.min(1.35, 1.04 + comboIdx * 0.02), delay: 0.025 });
  }

  /** 护身符触发音（先真牌轻敲，再接倍率重拍或暴击） */
  playTalismanTrigger(isMultiply: boolean, comboIdx = 0) {
    this.playSample(this.pickTileKey(), { volume: 0.65, rate: 1.12 });
    if (isMultiply) {
      this.playMultBurst(comboIdx);
    } else {
      this.playMultAdd(comboIdx);
    }
  }

  /** 番型盖章（实录重拍 + 稳重鼓托） */
  playYakuStamp(idx = 0) {
    this.playSample('kong', { volume: 0.9, rate: 0.94 + Math.min(0.2, idx * 0.04) });
    this.playSubDrum(0.18, 0.01, 105);
  }

  /** 玻璃牌碎裂（高频脆裂瞬态 + 真实麻将脆撞） */
  playGlassShatter() {
    this.playSample(this.pickTileKey(), { volume: 0.95, rate: 1.55 });
    this.playSample(this.pickDrawKey(), { volume: 0.72, rate: 1.78, delay: 0.045 });
    this.playSample('ting', { volume: 0.36, rate: 1.85, delay: 0.015 });
  }

  /** 全桌「牌桌炸弹」：真实双连重拍掀桌 + 沉雷鼓底 + 实录满桌麻将哗啦四散 + 胡牌亮音 */
  playBombExplosion() {
    this.playSample('pong', { volume: 1.0, rate: 0.96, delay: 0 });
    this.playSample('kong', { volume: 1.0, rate: 0.88, delay: 0.14 });
    this.playSubDrum(0.32, 0.15, 118);
    this.playSample('shuffle', {
      volume: 0.95,
      rate: 1.12,
      delay: 0.18,
      offset: 0.1,
      maxDuration: 0.9,
    });
    this.playSample('win', { volume: 0.72, rate: 1.0, delay: 0.36 });
  }

  /** 全桌「超级王炸」：三连真麻将重手拍桌 + 双连重雷堂鼓 + 完整实录哗啦掀桌 + 骰子飞溅 + 国风胡牌齐鸣 */
  playRocketNuke() {
    this.playSample(this.pickTileKey(), { volume: 0.95, rate: 0.98, delay: 0 });
    this.playSample('pong', { volume: 1.0, rate: 0.94, delay: 0.11 });
    this.playSample('kong', { volume: 1.0, rate: 0.85, delay: 0.22 });
    this.playSubDrum(0.32, 0.23, 125);
    this.playSubDrum(0.38, 0.4, 96);
    this.playSample('shuffle', {
      volume: 1.0,
      rate: 1.05,
      delay: 0.28,
      offset: 0,
      maxDuration: 1.35,
    });
    this.playSample('dice', { volume: 0.78, rate: 1.08, delay: 0.45, maxDuration: 0.7 });
    this.playSample('win', { volume: 0.9, rate: 1.0, delay: 0.52 });
    this.playSample('ting', { volume: 0.55, rate: 1.15, delay: 0.68 });
  }

  /** 胡牌赢分收尾：真麻将亮牌重拍 + 雅致国风胡牌音 + 短段哗啦收牌 */
  playClashWin() {
    this.playSample('pong', { volume: 0.95, rate: 1.0, delay: 0 });
    this.playSample('win', { volume: 0.85, rate: 1.0, delay: 0.07 });
    this.playSample('shuffle', {
      volume: 0.45,
      rate: 1.15,
      delay: 0.18,
      offset: 0.3,
      maxDuration: 0.45,
    });
  }

  /** 点炮 / 流局 / 落败：真实沉稳木钟 `deadwall.ogg` + 轻合手牌 */
  playClashLose() {
    this.playSample('deadwall', { volume: 0.85, rate: 1.0, delay: 0 });
    this.playSample(this.pickDrawKey(), { volume: 0.55, rate: 0.86, delay: 0.08 });
  }

  /** 金币 / 商店买卖：真实骰子清脆硬碰 + 玉磬轻鸣 */
  playCoin() {
    this.playSample('dice', { volume: 0.72, rate: 1.28, offset: 0.02, maxDuration: 0.28 });
    this.playSample('ting', { volume: 0.42, rate: 1.32, delay: 0.04 });
  }

  /** 吃 / 碰 / 杠 / 偷天换日 / 胡牌 真实麻将实录动作音 */
  playCallAction(tone: 'chi' | 'pon' | 'kan' | 'win' | 'skill') {
    if (tone === 'win') {
      this.playClashWin();
      return;
    }
    if (tone === 'chi') {
      // 吃牌：3 张顺子实录连拍「啪-啪-啪！」
      this.playSample(this.pickTileKey(), { volume: 0.9, rate: 0.98, delay: 0 });
      this.playSample(this.pickTileKey(), { volume: 0.95, rate: 1.02, delay: 0.068 });
      this.playSample(this.pickTileKey(), { volume: 1.0, rate: 1.06, delay: 0.136 });
      return;
    }
    if (tone === 'pon') {
      // 碰牌：重手实录碰牌「啪—啪！」
      this.playSample('pong', { volume: 1.0, rate: 0.98, delay: 0 });
      this.playSample(this.pickTileKey(), { volume: 0.92, rate: 1.04, delay: 0.075 });
      return;
    }
    if (tone === 'kan') {
      // 开杠：三连码齐 + 重手开杠实录「啪-啪-啪-啪！」
      this.playSample(this.pickTileKey(), { volume: 0.88, rate: 0.98, delay: 0 });
      this.playSample(this.pickTileKey(), { volume: 0.92, rate: 1.02, delay: 0.058 });
      this.playSample(this.pickTileKey(), { volume: 0.96, rate: 1.06, delay: 0.116 });
      this.playSample('kong', { volume: 1.0, rate: 0.95, delay: 0.175 });
      return;
    }
    // 偷天换日 / 定向换花色：实录台呢抽牌 + 摸牌 + 落掌啪声
    this.playSample('wall_rise', { volume: 0.78, rate: 1.25, delay: 0, maxDuration: 0.35 });
    this.playSample(this.pickDrawKey(), { volume: 0.82, rate: 1.05, delay: 0.06 });
    this.playSample(this.pickTileKey(), { volume: 0.95, rate: 1.02, delay: 0.145 });
  }
}

export const sound = new SoundManager();
