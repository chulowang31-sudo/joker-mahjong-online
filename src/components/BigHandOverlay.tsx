import React, { useEffect } from 'react';
import type { GameComplexity, HandSettlement, SeatState, YakuId } from '../engine/types';
import { sound } from '../utils/sound';

export type BigHandTier = 'none' | 'bomb' | 'rocket';

export interface BigHandMeta {
  tier: BigHandTier;
  headline: string;
  subline: string;
  winnerName: string;
  winnerAvatar: string;
  winTypeText: string;
  totalScore: number;
  yakuNames: string[];
}

const ROCKET_YAKU: Set<YakuId> = new Set(['big_three_dragons', 'all_honors', 'full_flush']);
const BOMB_YAKU: Set<YakuId> = new Set([
  'all_triplets',
  'pure_straight',
  'half_flush',
  'seven_pairs',
  'rinshan',
  'haitei',
]);

export function getBigHandThresholds(complexity: GameComplexity = 'standard'): {
  bombMin: number;
  rocketMin: number;
} {
  return complexity === 'full'
    ? { bombMin: 9500, rocketMin: 18000 }
    : { bombMin: 7500, rocketMin: 14000 };
}

/**
 * 判定一局胡牌是否达到全桌广播的「炸弹 / 王炸」特效等级
 */
export function classifyBigHand(
  settlement: HandSettlement | null,
  seats: readonly SeatState[],
  complexity: GameComplexity = 'standard'
): BigHandMeta | null {
  if (!settlement || settlement.kind === 'draw' || !settlement.scoreResult) return null;
  const score = settlement.scoreResult;
  const totalScore = score.totalScore;
  const yakuIds = score.yakuList.map((y) => y.id);
  const yakuNames = score.yakuList.map((y) => y.name);
  const winner =
    settlement.winnerSeat !== undefined ? seats[settlement.winnerSeat] : seats[0];
  const loser =
    settlement.loserSeat !== undefined ? seats[settlement.loserSeat] : undefined;

  const hasRocketYaku = yakuIds.some((id) => ROCKET_YAKU.has(id));
  const hasBombYaku = yakuIds.some((id) => BOMB_YAKU.has(id));

  // 按复杂度分级校准炸弹/王炸门槛，保持高光时刻的稀有惊喜感
  const { bombMin, rocketMin } = getBigHandThresholds(complexity);

  let tier: BigHandTier = 'none';
  if (totalScore >= rocketMin || hasRocketYaku) {
    tier = 'rocket';
  } else if (totalScore >= bombMin || hasBombYaku || score.yakuList.length >= 3) {
    tier = 'bomb';
  }
  if (tier === 'none') return null;

  const highlightYaku =
    score.yakuList.find((y) => ROCKET_YAKU.has(y.id))?.name ??
    score.yakuList.find((y) => BOMB_YAKU.has(y.id))?.name ??
    yakuNames[yakuNames.length - 1] ??
    '满贯大牌';

  const headline =
    tier === 'rocket'
      ? `超级王炸 · ${highlightYaku}！`
      : `牌桌炸弹 · ${highlightYaku}！`;

  const winTypeText =
    settlement.kind === 'tsumo'
      ? '自摸全桌通杀'
      : `一炮轰飞 ${loser?.name ?? '对手'}`;

  return {
    tier,
    headline,
    subline: `${winner.avatar} ${winner.name} ${winTypeText} · 预计 ${totalScore.toLocaleString()} 点！`,
    winnerName: winner.name,
    winnerAvatar: winner.avatar,
    winTypeText,
    totalScore,
    yakuNames,
  };
}

interface BigHandOverlayProps {
  meta: BigHandMeta;
  onFinish: () => void;
}

const PARTICLES = Array.from({ length: 28 }, (_, i) => {
  const angle = (i / 28) * Math.PI * 2;
  const dist = 140 + (i % 4) * 58;
  const tx = Math.round(Math.cos(angle) * dist);
  const ty = Math.round(Math.sin(angle) * dist);
  const hue = i % 3 === 0 ? '#fde047' : i % 3 === 1 ? '#fb7185' : '#38bdf8';
  const size = 8 + (i % 4) * 4;
  return { i, tx, ty, hue, size, rot: (i * 47) % 360 };
});

export const BigHandOverlay: React.FC<BigHandOverlayProps> = ({ meta, onFinish }) => {
  const isRocket = meta.tier === 'rocket';

  useEffect(() => {
    if (isRocket) sound.playRocketNuke();
    else sound.playBombExplosion();

    const timer = window.setTimeout(onFinish, isRocket ? 2400 : 2050);
    return () => window.clearTimeout(timer);
  }, [isRocket, onFinish]);

  return (
    <div
      className={`bighand-overlay tier-${meta.tier}`}
      onClick={onFinish}
      role="presentation"
      title="点击跳过特效"
    >
      {/* 撞击瞬间的全屏闪白 */}
      <div className="bh-flash" />

      {/* 能量冲击波多环 */}
      <div className="bh-shockwave ring-1" />
      <div className="bh-shockwave ring-2" />
      {isRocket && <div className="bh-shockwave ring-3" />}

      {/* 炸弹/王炸 飞行主体（纯 SVG 卡通立体炸弹 & 双紫金火箭） */}
      <div className="bh-projectile-stage">
        {isRocket ? (
          <div className="bh-rocket-duo">
            <svg viewBox="0 0 140 140" className="bh-rocket-svg rocket-left" aria-hidden="true">
              <defs>
                <linearGradient id="rkBody1" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#fde047" />
                  <stop offset="50%" stopColor="#f97316" />
                  <stop offset="100%" stopColor="#dc2626" />
                </linearGradient>
              </defs>
              <path d="M70 12 C92 34, 96 68, 90 100 L50 100 C44 68, 48 34, 70 12 Z" fill="url(#rkBody1)" stroke="#fff7ed" strokeWidth="3" />
              <polygon points="50,82 28,108 52,102" fill="#dc2626" />
              <polygon points="90,82 112,108 88,102" fill="#dc2626" />
              <circle cx="70" cy="56" r="14" fill="#fef08a" stroke="#7c2d12" strokeWidth="3" />
              <text x="70" y="62" textAnchor="middle" fontSize="15" fontWeight="900" fill="#b91c1c">王</text>
              <path d="M56 102 L70 134 L84 102 Z" fill="#fef08a" />
            </svg>
            <svg viewBox="0 0 140 140" className="bh-rocket-svg rocket-right" aria-hidden="true">
              <defs>
                <linearGradient id="rkBody2" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#e879f9" />
                  <stop offset="55%" stopColor="#7c3aed" />
                  <stop offset="100%" stopColor="#1d4ed8" />
                </linearGradient>
              </defs>
              <path d="M70 12 C92 34, 96 68, 90 100 L50 100 C44 68, 48 34, 70 12 Z" fill="url(#rkBody2)" stroke="#fdf4ff" strokeWidth="3" />
              <polygon points="50,82 28,108 52,102" fill="#4c1d95" />
              <polygon points="90,82 112,108 88,102" fill="#4c1d95" />
              <circle cx="70" cy="56" r="14" fill="#fae8ff" stroke="#581c87" strokeWidth="3" />
              <text x="70" y="62" textAnchor="middle" fontSize="15" fontWeight="900" fill="#6b21a8">炸</text>
              <path d="M56 102 L70 134 L84 102 Z" fill="#38bdf8" />
            </svg>
          </div>
        ) : (
          <svg viewBox="0 0 160 160" className="bh-bomb-svg" aria-hidden="true">
            <defs>
              <radialGradient id="bombShell" cx="38%" cy="35%" r="65%">
                <stop offset="0%" stopColor="#475569" />
                <stop offset="55%" stopColor="#0f172a" />
                <stop offset="100%" stopColor="#020617" />
              </radialGradient>
            </defs>
            {/* 引线与火星 */}
            <path d="M96 42 C110 20, 128 18, 138 30" fill="none" stroke="#d97706" strokeWidth="6" strokeLinecap="round" />
            <polygon points="140,18 144,28 154,30 144,34 140,44 136,34 126,30 136,28" fill="#fde047" />
            <circle cx="140" cy="30" r="5" fill="#ef4444" />
            {/* 雷管帽 */}
            <rect x="76" y="34" width="26" height="16" rx="4" transform="rotate(18 89 42)" fill="#f59e0b" stroke="#fef08a" strokeWidth="2" />
            {/* 炸弹球体 */}
            <circle cx="74" cy="94" r="52" fill="url(#bombShell)" stroke="#f59e0b" strokeWidth="4" />
            <ellipse cx="56" cy="74" rx="14" ry="8" transform="rotate(-30 56 74)" fill="#ffffff" opacity="0.25" />
            <text x="74" y="109" textAnchor="middle" fontSize="42" fontWeight="900" fill="#fde047" fontFamily="KaiTi, STKaiti, serif">
              炸
            </text>
          </svg>
        )}
      </div>

      {/* 爆裂四散星火与金片粒子 */}
      <div className="bh-particles" aria-hidden="true">
        {PARTICLES.map((p) => (
          <span
            key={p.i}
            className="bh-spark"
            style={
              {
                '--tx': `${p.tx}px`,
                '--ty': `${p.ty}px`,
                '--rot': `${p.rot}deg`,
                width: `${p.size}px`,
                height: `${p.size}px`,
                background: p.hue,
              } as React.CSSProperties
            }
          />
        ))}
      </div>

      {/* 中央砸屏烫金大字 + 全桌广播条 */}
      <div className="bh-banner">
        <div className="bh-broadcast-pill">
          📡 全桌大牌广播 · {meta.winnerAvatar} {meta.winnerName} 引爆牌桌！
        </div>
        <h1 className="bh-headline">{meta.headline}</h1>
        <div className="bh-subline">{meta.subline}</div>
        <div className="bh-yaku-strip">
          {meta.yakuNames.map((name, idx) => (
            <span key={idx} className="bh-yaku-chip">
              {name}
            </span>
          ))}
        </div>
        <div className="bh-skip-tip">点击任意处跳过特效</div>
      </div>
    </div>
  );
};
