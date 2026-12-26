import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Coins, FastForward, Flame, Sparkles, Trophy, Scale } from 'lucide-react';
import type { GameComplexity, HandSettlement, ScoreStep, SeatState } from '../engine/types';
import { formatHandTitle } from '../engine/complexity';
import { MahjongTile } from './MahjongTile';
import { TalismanBar } from './TalismanBar';
import { classifyBigHand, getBigHandThresholds } from './BigHandOverlay';
import { sound } from '../utils/sound';

interface SettlementModalProps {
  settlement: HandSettlement;
  seats: [SeatState, SeatState, SeatState, SeatState];
  handNumber: number;
  maxHands: number;
  complexity?: GameComplexity;
  reducedShake?: boolean;
  waitingReady?: boolean;
  waitingLabel?: string;
  onContinue: () => void;
  onReplayBigHand?: () => void;
}

function getStepPopInfo(
  step: ScoreStep | null,
  shatteredSet: ReadonlySet<string>
): { text: string; tone: 'chips' | 'mult' | 'xmult' | 'gold' | 'shatter' } {
  if (!step) return { text: '', tone: 'chips' };
  if (step.tileId && shatteredSet.has(step.tileId) && step.sourceType === 'material') {
    return { text: `×${step.mulMult ?? 1.6} 碎裂!`, tone: 'shatter' };
  }
  if (step.mulMult && step.mulMult > 1) {
    return { text: `×${step.mulMult}!`, tone: 'xmult' };
  }
  if (step.deltaGold && step.deltaGold > 0 && !step.deltaMult) {
    return { text: `+$${step.deltaGold}`, tone: 'gold' };
  }
  if (step.deltaMult && step.deltaMult > 0) {
    return { text: `+${step.deltaMult}倍`, tone: 'mult' };
  }
  if (step.deltaChips && step.deltaChips > 0) {
    return { text: `+${step.deltaChips}`, tone: 'chips' };
  }
  return { text: '', tone: 'chips' };
}

export const SettlementModal: React.FC<SettlementModalProps> = ({
  settlement,
  seats,
  handNumber,
  maxHands,
  complexity = 'standard',
  reducedShake = false,
  waitingReady = false,
  waitingLabel,
  onContinue,
  onReplayBigHand,
}) => {
  const isDraw = settlement.kind === 'draw';
  const score = settlement.scoreResult;
  const totalSteps = score?.steps.length ?? 0;

  const bigHandMeta = useMemo(
    () => classifyBigHand(settlement, seats, complexity),
    [settlement, seats, complexity]
  );

  const winnerIsHuman =
    settlement.winnerSeat !== undefined && seats[settlement.winnerSeat]?.controller === 'human';
  const speedStorageKey = winnerIsHuman ? 'jm_speed_self' : 'jm_speed_other';

  const [stepIndex, setStepIndex] = useState(isDraw ? totalSteps : 0);
  const [finished, setFinished] = useState(isDraw);
  const [playSpeed, setPlaySpeed] = useState<1 | 2>(() => {
    // 王炸演出默认保留 1× 震撼体验；普通对手胡牌默认 2× 快捷播报，按己方/对手分别记忆
    if (bigHandMeta?.tier === 'rocket') return 1;
    try {
      const saved = window.localStorage.getItem(speedStorageKey);
      if (saved === '1' || saved === '2') return Number(saved) as 1 | 2;
    } catch {
      // ignore
    }
    return winnerIsHuman ? 1 : 2;
  });
  const [shakeSeq, setShakeSeq] = useState(0);
  const playedDoneRef = useRef(false);

  const togglePlaySpeed = () => {
    setPlaySpeed((sp) => {
      const next: 1 | 2 = sp === 1 ? 2 : 1;
      try {
        window.localStorage.setItem(speedStorageKey, String(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const shatteredSet = useMemo(
    () => new Set(score?.shatteredTileIds ?? []),
    [score?.shatteredTileIds]
  );

  const thresholds = getBigHandThresholds(complexity);

  const currentStep =
    score && stepIndex > 0 ? score.steps[Math.min(stepIndex - 1, totalSteps - 1)] : null;
  const displayChips = finished ? score?.finalChips ?? 0 : currentStep?.chipsAfter ?? 0;
  const displayMult = finished ? score?.finalMult ?? 0 : currentStep?.multAfter ?? 0;
  const displayScore = finished
    ? score?.totalScore ?? 0
    : Math.round(displayChips * displayMult);

  useEffect(() => {
    if (isDraw || !score) return;
    if (finished) {
      if (!playedDoneRef.current) {
        playedDoneRef.current = true;
        const winnerIsHuman =
          settlement.winnerSeat !== undefined && seats[settlement.winnerSeat]?.controller === 'human';
        if (winnerIsHuman) sound.playClashWin();
        else sound.playClashLose();
      }
      return;
    }

    if (stepIndex >= totalSteps) {
      const t = window.setTimeout(() => setFinished(true), 280);
      return () => window.clearTimeout(t);
    }

    const step = score.steps[stepIndex];
    const baseDelay =
      step.sourceType === 'tile'
        ? 55
        : step.sourceType === 'yaku'
          ? 220
          : step.sourceType === 'talisman'
            ? 300
            : step.sourceType === 'material'
              ? 200
              : 230;
    const delay = Math.max(25, Math.round(baseDelay / playSpeed));

    const timer = window.setTimeout(() => {
      if (step.sourceType === 'yaku') {
        sound.playYakuStamp(stepIndex);
      } else if (step.sourceType === 'talisman') {
        const isMul = Boolean(step.mulMult && step.mulMult > 1);
        sound.playTalismanTrigger(isMul, stepIndex);
        if (isMul) setShakeSeq((n) => n + 1);
      } else if (step.sourceType === 'material') {
        if (step.tileId && shatteredSet.has(step.tileId)) {
          sound.playGlassShatter();
          setShakeSeq((n) => n + 1);
        } else if (step.mulMult && step.mulMult > 1) {
          sound.playMultBurst(stepIndex);
          setShakeSeq((n) => n + 1);
        } else if (step.deltaGold && step.deltaGold > 0) {
          sound.playCoin();
        } else {
          sound.playMultAdd(stepIndex);
        }
      } else if (step.sourceType === 'context') {
        if (step.mulMult && step.mulMult > 1) {
          sound.playMultBurst(stepIndex);
          setShakeSeq((n) => n + 1);
        } else {
          sound.playMultAdd(stepIndex);
        }
      } else {
        sound.playChipsPop(stepIndex);
      }
      setStepIndex((p) => p + 1);
    }, delay);

    return () => window.clearTimeout(timer);
  }, [isDraw, score, finished, stepIndex, totalSteps, settlement.winnerSeat, seats, shatteredSet, playSpeed]);

  const someoneBusted = seats.some((s) => s.points < 0);
  const isFinal = handNumber >= maxHands || someoneBusted;
  const winner =
    settlement.winnerSeat !== undefined ? seats[settlement.winnerSeat] : null;
  const loser =
    settlement.loserSeat !== undefined ? seats[settlement.loserSeat] : null;

  const activeTileId = !finished && currentStep?.tileId ? currentStep.tileId : null;
  const activeTalId = !finished && currentStep?.talismanId ? currentStep.talismanId : null;
  const popInfo = getStepPopInfo(currentStep, shatteredSet);

  const heatClass =
    displayMult >= 35 ? 'heat-nova' : displayMult >= 15 ? 'heat-fire' : '';
  const chipsPulse = !finished && Boolean(currentStep?.deltaChips);
  const multPulse = !finished && Boolean(currentStep?.deltaMult);
  const xmultPulse = !finished && Boolean(currentStep?.mulMult && currentStep.mulMult > 1);

  return (
    <div className="modal-backdrop">
      <div
        key={`stage_${shakeSeq > 0 ? shakeSeq : 'idle'}`}
        className={`settlement-stage ${heatClass} ${!reducedShake && shakeSeq > 0 && !finished ? 'stage-hit-shake' : ''}`}
      >
        {isDraw ? (
          <div className="settle-draw-head">
            <Scale size={28} />
            <div>
              <h2>{formatHandTitle(handNumber)} · 荒牌流局</h2>
              <p>牌山摸空，听牌者瓜分不听者 3,000 点罚符</p>
            </div>
          </div>
        ) : (
          <>
            <div className="settle-win-head">
              <div className="settle-winner-info">
                <span className="opp-avatar">{winner?.avatar}</span>
                <div>
                  <div className="settle-title-row">
                    <h2>
                      {winner?.name}{' '}
                      {settlement.kind === 'tsumo' ? '自摸胡牌！' : `荣和 ${loser?.name}！`}
                    </h2>
                    <span
                      className={`settle-kind-badge ${winner?.controller === 'human' ? 'is-me' : 'is-ai'}`}
                    >
                      {settlement.kind === 'tsumo' ? '三家分摊' : '点炮全赔'}
                    </span>
                    {bigHandMeta && (
                      <span className={`big-tier-tag tier-${bigHandMeta.tier}`}>
                        {bigHandMeta.tier === 'rocket' ? '🚀 超级王炸' : '💣 牌桌炸弹'}
                      </span>
                    )}
                    {bigHandMeta && onReplayBigHand && (
                      <button
                        type="button"
                        className="replay-bomb-btn"
                        onClick={onReplayBigHand}
                        title="再看一遍全桌炸弹大特效！"
                      >
                        <Flame size={12} /> 重播特效
                      </button>
                    )}
                  </div>
                  <div className="opp-yaku-line">
                    {score?.yakuList.map((y, i) => (
                      <span
                        key={i}
                        className={`mini-yaku is-player ${
                          !finished && currentStep?.sourceType === 'yaku' && currentStep.label.startsWith(y.name)
                            ? 'is-stamping'
                            : ''
                        }`}
                      >
                        {y.name} Lv.{y.level}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              {/* Balatro 风格双色火焰记分仪表盘 */}
              <div className={`balatro-scoreboard ${heatClass}`}>
                <div className="bs-equation">
                  <div
                    key={`c_${stepIndex}`}
                    className={`bs-box is-chips ${chipsPulse ? 'is-bouncing' : ''}`}
                  >
                    <span className="bs-box-label">底分</span>
                    <strong className="bs-box-val">{displayChips.toLocaleString()}</strong>
                  </div>
                  <span className={`bs-times ${xmultPulse ? 'is-blasting' : ''}`}>×</span>
                  <div
                    key={`m_${stepIndex}`}
                    className={`bs-box is-mult ${
                      xmultPulse ? 'is-xmult-blast' : multPulse ? 'is-bouncing' : ''
                    }`}
                  >
                    <span className="bs-box-label">倍率</span>
                    <strong className="bs-box-val">{displayMult.toLocaleString()}</strong>
                  </div>
                </div>
                <div
                  key={`s_${finished ? 'done' : stepIndex}`}
                  className={`bs-total ${finished ? 'is-final-slam' : xmultPulse ? 'is-surge' : ''}`}
                >
                  {displayScore.toLocaleString()} <small>点</small>
                </div>
                {finished && score?.softCapNote && (
                  <div className="bs-softcap-note" title="为防止中后期单局无限膨胀，超出满贯线的溢出部分按规则折算">
                    ⚖️ {score.softCapNote}
                  </div>
                )}
                {finished && !bigHandMeta && score && score.totalScore < thresholds.bombMin && (
                  <div className="bs-bomb-gap-note">
                    本档 💣 炸弹线 {thresholds.bombMin.toLocaleString()} 点（差 {(thresholds.bombMin - score.totalScore).toLocaleString()} 点）
                  </div>
                )}
              </div>
            </div>

            {!finished && (
              <div className={`clash-ticker tone-${popInfo.tone}`}>
                <Sparkles size={15} />
                <span className="ticker-label">
                  {currentStep ? `${currentStep.label}：${currentStep.detail}` : '小丑算分连击启动...'}
                </span>
                {popInfo.text && (
                  <span className={`ticker-pop-pill tone-${popInfo.tone}`}>{popInfo.text}</span>
                )}
                <button
                  type="button"
                  className={`skip-btn ${playSpeed === 2 ? 'is-speed-on' : ''}`}
                  onClick={togglePlaySpeed}
                  title={`分别记忆${winnerIsHuman ? '己方' : '对手'}胡牌播报速度（1× / 2×）`}
                >
                  {playSpeed === 2 ? '2× 极速' : '1× 加速'}
                </button>
                <button
                  type="button"
                  className="skip-btn"
                  onClick={() => {
                    setStepIndex(totalSteps);
                    setFinished(true);
                  }}
                >
                  <FastForward size={13} /> 跳过
                </button>
              </div>
            )}

            <TalismanBar
              talismans={settlement.winnerTalismans ?? []}
              maxSlots={Math.max(3, (settlement.winnerTalismans ?? []).length)}
              activeTalismanId={activeTalId}
              activePopText={popInfo.text}
              activePopTone={popInfo.tone === 'shatter' ? 'xmult' : popInfo.tone}
              compact
            />

            {/* 算分贡献明细汇总 */}
            {finished && score && (
              <div className="settle-contrib-row">
                {score.steps
                  .filter(
                    (s) =>
                      s.sourceType === 'talisman' ||
                      s.sourceType === 'material' ||
                      s.sourceType === 'context'
                  )
                  .map((s) => (
                    <span
                      key={s.id}
                      className={`contrib-chip type-${s.sourceType}`}
                    >
                      <strong>{s.label}</strong> {s.detail}
                    </span>
                  ))}
              </div>
            )}

            <div className="settle-hand-row">
              {(settlement.winnerClosedTiles ?? []).map((tile) => (
                <MahjongTile
                  key={tile.id}
                  tile={tile}
                  size="sm"
                  active={activeTileId === tile.id}
                  activePopText={activeTileId === tile.id ? popInfo.text : undefined}
                  popTone={popInfo.tone}
                  shattered={shatteredSet.has(tile.id) && (finished || stepIndex > 0)}
                  isLatestDiscard={settlement.winningTile?.id === tile.id}
                />
              ))}
              {(settlement.winnerOpenMelds ?? []).length > 0 && (
                <div className="settle-open-melds">
                  {(settlement.winnerOpenMelds ?? []).map((om) => (
                    <div key={om.id} className="meld-group">
                      {om.tiles.map((t, i) => (
                        <MahjongTile
                          key={t.id}
                          tile={t}
                          size="xs"
                          faceDown={om.type === 'ankan' && (i === 0 || i === 3)}
                          active={activeTileId === t.id}
                          activePopText={activeTileId === t.id ? popInfo.text : undefined}
                          popTone={popInfo.tone}
                          shattered={shatteredSet.has(t.id) && (finished || stepIndex > 0)}
                        />
                      ))}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}

        {/* 金钟护体减伤与格挡播报 */}
        {settlement.shieldNotes && settlement.shieldNotes.length > 0 && (
          <div className="settle-shield-banner">
            {settlement.shieldNotes.map((note, idx) => (
              <div key={idx}>{note}</div>
            ))}
          </div>
        )}

        {/* 实付/实收透明对账条（自摸进位、格挡扣减一目了然） */}
        {settlement.payoutNote && (
          <div className="settle-payout-bar">
            🧾 {settlement.payoutNote}
          </div>
        )}

        {/* 四家点数增减表 */}
        <div className="settle-points-grid">
          {seats.map((s) => {
            const delta = settlement.pointDeltas[s.seat];
            const isTenpai = settlement.tenpaiSeats.includes(s.seat);
            return (
              <div
                key={s.seat}
                className={`settle-seat-card ${s.isHuman ? 'is-me' : ''} ${delta > 0 ? 'is-gain' : delta < 0 ? 'is-loss' : ''}`}
              >
                <div className="ssc-head">
                  <span>{s.avatar}</span>
                  <strong>{s.name}</strong>
                  {isDraw && (
                    <span className={`tenpai-tag ${isTenpai ? 'is-yes' : 'is-no'}`}>
                      {isTenpai ? '听牌' : '未听'}
                    </span>
                  )}
                </div>
                <div className="ssc-points">{s.points.toLocaleString()}</div>
                <div className={`ssc-delta ${delta > 0 ? 'pos' : delta < 0 ? 'neg' : ''}`}>
                  {delta > 0 ? `+${delta.toLocaleString()}` : delta < 0 ? delta.toLocaleString() : '±0'}
                </div>
              </div>
            );
          })}
        </div>

        <div className="settle-footer">
          <div className="reward-chip">
            <Coins size={14} /> 本局金币 +${settlement.goldEarned}
            <small>（{settlement.goldDetail}）</small>
          </div>

          <button
            type="button"
            className="btn-gold"
            disabled={!finished || waitingReady}
            onClick={onContinue}
          >
            {!finished ? (
              '算分结算中…'
            ) : waitingReady ? (
              waitingLabel ?? '已准备，等待好友确认…'
            ) : isFinal ? (
              <>
                <Trophy size={16} /> 查看终局排名
              </>
            ) : (
              <>
                前往神秘雀摊 <ArrowRight size={16} />
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
