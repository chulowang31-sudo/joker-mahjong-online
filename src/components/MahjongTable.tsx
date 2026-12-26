import React, { useMemo, useState } from 'react';
import { Sparkles, Wand2, Zap, Shield, Flame, AlertTriangle } from 'lucide-react';
import type {
  ClaimOption,
  MahjongTableState,
  PlayerSelfActions,
  SeatIndex,
  SeatState,
  SelfKanOption,
} from '../engine/types';
import { analyzeTenpai, getWaitingKinds } from '../engine/handEval';
import { indexToSuitValue, kindLabel, makeTile, tileKindIndex } from '../engine/tiles';
import { formatHandTitle, getComplexityPreset } from '../engine/complexity';
import { scoreMahjongWin } from '../engine/scoring';
import {
  computeVisibleKindCounts,
  getSwapSkillCost,
  getTargetedSwapCost,
  TARGETED_SWAP_CHARGES,
  WIND_LABELS,
} from '../engine/table';
import { MahjongTile } from './MahjongTile';
import { TalismanBar } from './TalismanBar';
import { getBigHandThresholds } from './BigHandOverlay';

interface MahjongTableProps {
  state: MahjongTableState;
  selfActions: PlayerSelfActions;
  godView?: boolean;
  readOnly?: boolean;
  onDiscard: (tileId: string) => void;
  onClaim: (choice: ClaimOption | 'pass') => void;
  onTsumo: () => void;
  onSelfKan: (kan: SelfKanOption) => void;
  onToggleSwapMode: () => void;
  onUseSwapSkill: (tileId: string) => void;
  onUseTargetedSwap?: (tileId: string, targetSuit: 'm' | 'p' | 's') => void;
}

function getOpponentDangerReason(seat: SeatState): string | null {
  const highRiskIds = new Set(['blueprint_mirror', 'wild_alchemist', 'flush_monarch', 'rich_tycoon']);
  const rareTals = seat.talismans.filter((t) => t.rarity === 'rare' || t.rarity === 'legendary');
  const hasCore = seat.talismans.some((t) => highRiskIds.has(t.id));
  const reasons: string[] = [];
  if (hasCore) {
    const names = seat.talismans
      .filter((t) => highRiskIds.has(t.id) || t.rarity !== 'common')
      .map((t) => t.name)
      .join('+');
    reasons.push(`持有高倍核【${names}】`);
  } else if (rareTals.length >= 2) {
    reasons.push(`${rareTals.map((t) => t.name).join('+')}`);
  }
  if (seat.openMelds.length >= 2) reasons.push(`已副露 ${seat.openMelds.length} 组`);
  if (reasons.length === 0) return null;
  return `⚠️ 高危防炮（${reasons.join(' · ')}）— 切生张前留意点炮风险！`;
}

function SeatBadge({
  seat,
  windLabel,
  isDealer,
  isTurn,
  position,
  showOpenHand,
}: {
  seat: SeatState;
  windLabel: string;
  isDealer: boolean;
  isTurn: boolean;
  position: 'top' | 'left' | 'right';
  showOpenHand: boolean;
}) {
  const closedCount = seat.hand.length + (seat.drawnTile ? 1 : 0);
  const dangerReason = getOpponentDangerReason(seat);
  return (
    <div className={`seat-card pos-${position} ${isTurn ? 'is-active-turn' : ''} ${dangerReason ? 'is-danger-seat' : ''}`}>
      <div className="seat-card-top">
        <span className="seat-avatar">{seat.avatar}</span>
        <div className="seat-meta">
          <div className="seat-name-row">
            <strong>{seat.name}</strong>
            <span className="seat-wind-tag">{windLabel}</span>
            {isDealer && <span className="dealer-tag">庄</span>}
            {dangerReason && (
              <span className="danger-tag">
                <AlertTriangle size={10} /> 高危
                <span className="rich-hover-card danger-hover-card" role="tooltip">
                  <strong>对手高危防炮预警</strong>
                  <span>{dangerReason}</span>
                </span>
              </span>
            )}
          </div>
          <div className="seat-points">{seat.points.toLocaleString()}</div>
        </div>
      </div>

      <div className="seat-status-row">
        <span className="seat-hand-count">
          {seat.modelTag ?? `暗牌 ${closedCount} 张`}
        </span>
        {seat.talismans.length > 0 && (
          <div className="seat-tals">
            {seat.talismans.map((t, i) => (
              <span key={i} className="seat-tal-dot" title={`${t.name}：${t.desc}`}>
                {t.icon}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* 上帝视角展开真实手牌，普通视角显示牌背 */}
      {showOpenHand ? (
        <div className="seat-god-hand">
          {seat.hand.map((tile) => (
            <MahjongTile key={tile.id} tile={tile} size="xs" />
          ))}
          {seat.drawnTile && (
            <span className="god-drawn-gap">
              <MahjongTile tile={seat.drawnTile} size="xs" isDrawn />
            </span>
          )}
        </div>
      ) : (
        <div className="seat-backs-strip">
          {Array.from({ length: Math.min(closedCount, 13) }, (_, i) => (
            <span key={i} className="mini-back" />
          ))}
          {seat.drawnTile && <span className="mini-back is-drawn-back" />}
        </div>
      )}

      {seat.openMelds.length > 0 && (
        <div className="seat-open-melds">
          {seat.openMelds.map((om) => (
            <div key={om.id} className="meld-group">
              {om.tiles.map((t, i) => (
                <MahjongTile
                  key={t.id}
                  tile={t}
                  size="xs"
                  faceDown={!showOpenHand && om.type === 'ankan' && (i === 0 || i === 3)}
                />
              ))}
            </div>
          ))}
        </div>
      )}

      {seat.lastThought && (
        <div className="seat-thought-bubble" title={seat.lastThought}>
          💬 {seat.lastThought}
        </div>
      )}
    </div>
  );
}

function DiscardRiver({
  seat,
  lastDiscardId,
  align,
}: {
  seat: SeatState;
  lastDiscardId: string | null;
  align: 'top' | 'left' | 'right' | 'bottom';
}) {
  return (
    <div className={`river river-${align}`}>
      {seat.discards.map((tile) => (
        <MahjongTile
          key={tile.id}
          tile={tile}
          size="xs"
          isLatestDiscard={tile.id === lastDiscardId}
        />
      ))}
    </div>
  );
}

export const MahjongTable: React.FC<MahjongTableProps> = ({
  state,
  selfActions,
  godView = false,
  readOnly = false,
  onDiscard,
  onClaim,
  onTsumo,
  onSelfKan,
  onToggleSwapMode,
  onUseSwapSkill,
  onUseTargetedSwap,
}) => {
  const [hoveredKind, setHoveredKind] = useState<number | null>(null);
  const [targetedSuit, setTargetedSuit] = useState<'random' | 'm' | 'p' | 's'>('random');

  // 动态视角旋转：底部始终渲染当前活跃真人（0真人观战时以 0 号位为底边）
  const viewerSeat: SeatIndex = state.activeHumanSeat ?? 0;
  const rightSeat = ((viewerSeat + 1) % 4) as SeatIndex;
  const topSeat = ((viewerSeat + 2) % 4) as SeatIndex;
  const leftSeat = ((viewerSeat + 3) % 4) as SeatIndex;

  const viewer = state.seats[viewerSeat];
  const isViewerTurn =
    !readOnly &&
    state.phase === 'player_turn' &&
    state.currentSeat === viewerSeat &&
    viewer.controller === 'human';
  const isClaimPrompt =
    !readOnly && state.phase === 'claim_prompt' && state.claimSeat === viewerSeat;
  const lastDiscardId = state.lastDiscard?.tile.id ?? null;

  const fullClosed = useMemo(
    () => (viewer.drawnTile ? [...viewer.hand, viewer.drawnTile] : viewer.hand),
    [viewer.hand, viewer.drawnTile]
  );

  const visibleCounts = useMemo(
    () => computeVisibleKindCounts(state, viewerSeat),
    [state, viewerSeat]
  );

  const tenpai = useMemo(
    () => analyzeTenpai(fullClosed, viewer.openMelds, visibleCounts),
    [fullClosed, viewer.openMelds, visibleCounts]
  );

  const waitingKinds = useMemo(
    () => (!isViewerTurn ? getWaitingKinds(viewer.hand, viewer.openMelds) : []),
    [isViewerTurn, viewer.hand, viewer.openMelds]
  );

  const renderWaitChips = (kinds: readonly number[], limit: number) =>
    kinds.slice(0, limit).map((w) => {
      const rem = Math.max(0, 4 - (visibleCounts[w] ?? 0));
      return (
        <span
          key={w}
          className={`wait-pill ${rem === 0 ? 'is-dead-wait' : ''}`}
          title={rem === 0 ? '牌桌与手中已见 4 张，仅靠赖子或不可再摸出' : `按明面与手牌扣减，未见 ${rem} 张`}
        >
          {kindLabel(w)}
          <small>{rem === 0 ? '绝张' : `未见${rem}`}</small>
        </span>
      );
    });

  const recByKind = useMemo(() => {
    const map = new Map<number, number[]>();
    for (const r of tenpai.discardRecommendations) {
      map.set(r.discardKind, r.waits);
    }
    return map;
  }, [tenpai.discardRecommendations]);

  const hoveredWaits = hoveredKind !== null ? recByKind.get(hoveredKind) : undefined;
  const bestRec = tenpai.discardRecommendations[0];
  const hasIsolatedHonor = fullClosed.some(
    (t) =>
      t.suit === 'z' &&
      t.material === 'normal' &&
      fullClosed.filter((x) => x.suit === 'z' && x.value === t.value).length === 1
  );

  const preset = getComplexityPreset(state.complexity);
  const thresholds = getBigHandThresholds(state.complexity);
  const swapCost = getSwapSkillCost(viewer, state.complexity);
  const targetedSwapCost = getTargetedSwapCost(viewer, state.complexity);
  const calcInterestDrop = (cost: number) => {
    if (cost <= 0) return 0;
    const before = Math.min(5, Math.floor(Math.max(0, viewer.gold) / 5));
    const after = Math.min(5, Math.floor(Math.max(0, viewer.gold - cost) / 5));
    return Math.max(0, before - after);
  };
  const swapInterestDrop = calcInterestDrop(swapCost);
  const targetedInterestDrop = calcInterestDrop(targetedSwapCost);
  const canRandomSwap =
    isViewerTurn && viewer.swapSkillLeft > 0 && state.wall.length > 0 && viewer.gold >= swapCost;
  const canTargetedSwap =
    preset.enableTargetedSwap &&
    isViewerTurn &&
    viewer.swapSkillLeft >= TARGETED_SWAP_CHARGES &&
    state.wall.length > 0 &&
    viewer.gold >= targetedSwapCost;

  // 估算听牌/自摸时的预计大牌档位，给玩家「距离炸弹/王炸」的直观火焰盼头
  const expectedBigBadge = useMemo(() => {
    if (readOnly || viewer.controller !== 'human') return null;
    let sampleClosed = fullClosed;
    if (!selfActions.canTsumo) {
      const waitKind = waitingKinds[0] ?? bestRec?.waits[0];
      if (waitKind === undefined) return null;
      const base13 =
        waitingKinds.length > 0
          ? viewer.hand
          : fullClosed.filter((_, idx) => {
              const dropIdx = fullClosed.findIndex(
                (x) => tileKindIndex(x.suit, x.value) === bestRec?.discardKind
              );
              return idx !== dropIdx;
            });
      const sv = indexToSuitValue(waitKind);
      sampleClosed = [...base13, makeTile(sv.suit, sv.value, 'normal')];
    }
    const est = scoreMahjongWin(sampleClosed, viewer.openMelds, viewer.talismans, state.yakuLevels, {
      isTsumo: true,
      isMenzen: viewer.openMelds.every((m) => m.type === 'ankan'),
      gold: viewer.gold,
      points: viewer.points,
      complexity: state.complexity,
      lostLastHand: Boolean(viewer.lostLastHand),
      lossStreak: viewer.lossStreak ?? (viewer.lostLastHand ? 1 : 0),
      dryRun: true,
    });
    if (est.totalScore >= thresholds.rocketMin) {
      return { tier: 'rocket', text: `🚀 预计王炸 ~${est.totalScore.toLocaleString()}` };
    }
    if (est.totalScore >= thresholds.bombMin) {
      return { tier: 'bomb', text: `💣 预计炸弹 ~${est.totalScore.toLocaleString()}` };
    }
    return {
      tier: 'normal',
      text: `预计 ~${est.totalScore.toLocaleString()}点(炸线${(thresholds.bombMin / 1000).toFixed(1)}k)`,
    };
  }, [
    readOnly,
    viewer,
    fullClosed,
    selfActions.canTsumo,
    waitingKinds,
    bestRec,
    state.yakuLevels,
    state.complexity,
    thresholds.bombMin,
    thresholds.rocketMin,
  ]);

  const viewerHasShield = viewer.talismans.some((t) => t.id === 'aegis_shield');
  const viewerLossStreak = viewer.lossStreak ?? 0;

  const handleTileAction = (tileId: string) => {
    if (!isViewerTurn) return;
    if (state.swapMode) {
      if (targetedSuit !== 'random' && onUseTargetedSwap && canTargetedSwap) {
        onUseTargetedSwap(tileId, targetedSuit);
        setTargetedSuit('random');
      } else if (canRandomSwap) {
        onUseSwapSkill(tileId);
      }
    } else {
      onDiscard(tileId);
    }
  };

  const windOf = (sIdx: SeatIndex) => WIND_LABELS[(sIdx - state.dealerSeat + 4) % 4];

  return (
    <div className="mj-arena">
      {state.callBanner && (
        <div
          key={state.callBanner.timestamp}
          className={`call-banner tone-${state.callBanner.tone}`}
        >
          <span className="cb-who">{state.seats[state.callBanner.seat].name}</span>
          <span className="cb-text">{state.callBanner.text}</span>
        </div>
      )}

      <div className="arena-board">
        <div className="board-top">
          <SeatBadge
            seat={state.seats[topSeat]}
            windLabel={windOf(topSeat)}
            isDealer={state.dealerSeat === topSeat}
            isTurn={state.currentSeat === topSeat && (state.phase === 'ai_thinking' || readOnly)}
            position="top"
            showOpenHand={godView}
          />
        </div>

        <div className="board-middle">
          <SeatBadge
            seat={state.seats[leftSeat]}
            windLabel={windOf(leftSeat)}
            isDealer={state.dealerSeat === leftSeat}
            isTurn={state.currentSeat === leftSeat && (state.phase === 'ai_thinking' || readOnly)}
            position="left"
            showOpenHand={godView}
          />

          <div className="table-center-well">
            <div className="well-top">
              <DiscardRiver seat={state.seats[topSeat]} lastDiscardId={lastDiscardId} align="top" />
            </div>

            <div className="well-mid">
              <DiscardRiver seat={state.seats[leftSeat]} lastDiscardId={lastDiscardId} align="left" />

              <div className="center-compass">
                <div className="compass-round">{formatHandTitle(state.handNumber)}</div>
                <div className="compass-wall">
                  余牌 <strong>{state.wall.length}</strong>
                </div>
                <div className="compass-turn">
                  <span
                    className={`turn-dot ${state.currentSeat === viewerSeat ? 'is-me' : ''}`}
                  />
                  {state.phase === 'claim_prompt' && state.claimSeat !== null
                    ? `等待 ${state.seats[state.claimSeat].name}`
                    : state.currentSeat === viewerSeat && viewer.controller === 'human'
                      ? `轮到 ${viewer.name}`
                      : `${state.seats[state.currentSeat].name} 思考中`}
                </div>
                <div className="compass-log">{state.actionLog[0] ?? ''}</div>
              </div>

              <DiscardRiver seat={state.seats[rightSeat]} lastDiscardId={lastDiscardId} align="right" />
            </div>

            <div className="well-bottom">
              <DiscardRiver seat={state.seats[viewerSeat]} lastDiscardId={lastDiscardId} align="bottom" />
            </div>
          </div>

          <SeatBadge
            seat={state.seats[rightSeat]}
            windLabel={windOf(rightSeat)}
            isDealer={state.dealerSeat === rightSeat}
            isTurn={state.currentSeat === rightSeat && (state.phase === 'ai_thinking' || readOnly)}
            position="right"
            showOpenHand={godView}
          />
        </div>
      </div>

      {/* 底部视角操作区 */}
      <section className={`player-dock ${readOnly ? 'is-readonly' : ''}`}>
        <div className="dock-info-row">
          <div className="viewer-badge">
            <span>{viewer.avatar}</span>
            <strong>{viewer.name}</strong>
            <span className="seat-wind-tag">{windOf(viewerSeat)}</span>
            {state.dealerSeat === viewerSeat && <span className="dealer-tag">庄</span>}
            <span className="viewer-pts">{viewer.points.toLocaleString()}</span>
            {viewerHasShield && (
              <span className="viewer-status-pill is-shield" title="持有【金钟护体】：挨自摸/点炮扣分立减 35% 并返 $2">
                🛡️ 护体-35%
              </span>
            )}
            {viewerLossStreak >= 2 && (
              <span className="viewer-status-pill is-streak" title="连续多局未胡：触发【绝地翻盘令】可吃满 +100底分/×1.55">
                🔥 连败{viewerLossStreak}局
              </span>
            )}
          </div>

          <div className="dock-talismans">
            <TalismanBar talismans={viewer.talismans} maxSlots={state.maxTalismans} compact />
          </div>

          <div className="dock-assist">
            <div
              className={`tenpai-strip ${
                selfActions.canTsumo || waitingKinds.length > 0
                  ? 'is-hot'
                  : hoveredWaits || bestRec
                    ? 'is-ready'
                    : ''
              }`}
            >
              {viewer.controller === 'bot' ? (
                <>
                  <Shield size={14} />{' '}
                  {viewer.lastThought
                    ? `💬 ${viewer.lastThought}`
                    : `${viewer.modelTag ?? 'AI 视角'} · ${tenpai.readyProgress}`}
                </>
              ) : selfActions.canTsumo ? (
                <>
                  <Flame size={14} /> <strong>已可自摸胡牌！</strong>
                </>
              ) : isViewerTurn && state.swapMode ? (
                <>
                  <Wand2 size={14} /> <strong>偷天换日：</strong>点击 1 张手牌从牌山重摸
                </>
              ) : isViewerTurn && hoveredWaits ? (
                <>
                  <Sparkles size={14} /> 切掉此牌 → 听{' '}
                  <span className="wait-pill-row">{renderWaitChips(hoveredWaits, 5)}</span>
                  {hoveredWaits.length > 5 ? ` 等${hoveredWaits.length}种` : ''}
                </>
              ) : isViewerTurn && bestRec ? (
                <>
                  <Sparkles size={14} /> 推荐切 <strong>{kindLabel(bestRec.discardKind)}</strong> →
                  听 <span className="wait-pill-row">{renderWaitChips(bestRec.waits, 4)}</span>
                </>
              ) : waitingKinds.length > 0 ? (
                <>
                  <Zap size={14} /> <strong>听牌中！</strong>等{' '}
                  <span className="wait-pill-row">{renderWaitChips(waitingKinds, 5)}</span>
                </>
              ) : (
                <>
                  <Shield size={14} /> {tenpai.readyProgress}
                  {isViewerTurn ? ' · 单击切牌' : ''}
                </>
              )}
              {expectedBigBadge && (
                <span className={`tenpai-est-pill tier-${expectedBigBadge.tier}`}>
                  {expectedBigBadge.text}
                </span>
              )}
            </div>

            {viewer.controller === 'human' && !readOnly && (
              <button
                type="button"
                className={`swap-skill-btn ${state.swapMode ? 'is-active' : ''} ${
                  isViewerTurn && hasIsolatedHonor && canRandomSwap && !state.swapMode
                    ? 'is-suggested'
                    : ''
                }`}
                disabled={!state.swapMode && !canRandomSwap && !canTargetedSwap}
                onClick={() => {
                  if (state.swapMode) setTargetedSuit('random');
                  onToggleSwapMode();
                }}
                title={
                  preset.swapFreeAll
                    ? '轻度模式：每局 2 次【偷天换日】全免费，点击任意卡手牌重摸'
                    : swapCost > 0
                      ? `下次随机换牌需 $${swapCost}；也可切换指定花色（耗 ${TARGETED_SWAP_CHARGES} 次 + ${targetedSwapCost === 0 ? '免费' : `$${targetedSwapCost}`}）`
                      : hasIsolatedHonor
                        ? '检测到孤张字牌，本次【偷天换日】免费！'
                        : '首次换牌免费，首次定向换花色仅 $1'
                }
              >
                <Wand2 size={14} />
                <span>
                  {state.swapMode
                    ? '取消换牌'
                    : `偷天换日 ${swapCost === 0 ? '免费' : `$${swapCost}`}`}
                </span>
                <span className="skill-left">{viewer.swapSkillLeft}</span>
              </button>
            )}
          </div>
        </div>

        {/* 换牌模式切换条：轻度模式保持极简不弹二级栏，标准/狂欢支持定向换万筒条 */}
        {isViewerTurn && state.swapMode && preset.enableTargetedSwap && (
          <div className="swap-mode-bar">
            <span className="swap-mode-tip">
              {targetedSuit === 'random'
                ? `点击任意手牌随机重摸（本次 ${swapCost === 0 ? '免费' : `$${swapCost}`}${swapInterestDrop > 0 ? `，⚠️掉$${swapInterestDrop}息` : ''}）`
                : `点击任意手牌定向换【${targetedSuit === 'm' ? '万' : targetedSuit === 'p' ? '筒' : '条'}】（耗 ${TARGETED_SWAP_CHARGES} 次 · ${
                    targetedSwapCost === 0 ? '免费!' : `$${targetedSwapCost}`
                  }${targetedInterestDrop > 0 ? `，⚠️掉$${targetedInterestDrop}息` : ''}）`}
            </span>
            <div className="swap-mode-btns">
              <button
                type="button"
                className={`sm-btn ${targetedSuit === 'random' ? 'is-active' : ''}`}
                disabled={!canRandomSwap}
                onClick={() => setTargetedSuit('random')}
              >
                随机 ({swapCost === 0 ? '免费' : `$${swapCost}`}{swapInterestDrop > 0 ? `·掉$${swapInterestDrop}息` : ''})
              </button>
              {(['m', 'p', 's'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  className={`sm-btn is-targeted ${targetedSuit === s ? 'is-active' : ''}`}
                  disabled={!canTargetedSwap}
                  onClick={() => setTargetedSuit(s)}
                >
                  定向{s === 'm' ? '万' : s === 'p' ? '筒' : '条'} ({targetedSwapCost === 0 ? '免' : `$${targetedSwapCost}`}{targetedInterestDrop > 0 ? `·掉$${targetedInterestDrop}息` : ''})
                </button>
              ))}
            </div>
          </div>
        )}

        {(isClaimPrompt ||
          (isViewerTurn && (selfActions.canTsumo || selfActions.kans.length > 0))) && (
          <div className="call-action-bar">
            {isViewerTurn && selfActions.canTsumo && (
              <button type="button" className="call-btn is-win" onClick={onTsumo}>
                自摸胡牌！
              </button>
            )}
            {isViewerTurn &&
              selfActions.kans.map((kan) => (
                <button
                  key={kan.id}
                  type="button"
                  className="call-btn is-kan"
                  onClick={() => onSelfKan(kan)}
                >
                  {kan.label}
                </button>
              ))}

            {isClaimPrompt && (
              <>
                <span className="claim-tip">
                  {state.lastDiscard &&
                    `${state.seats[state.lastDiscard.seat].name} 打出【${kindLabel(
                      tileKindIndex(state.lastDiscard.tile.suit, state.lastDiscard.tile.value)
                    )}】`}
                </span>
                {state.pendingClaims.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`call-btn ${
                      opt.type === 'ron'
                        ? 'is-win'
                        : opt.type === 'minkan'
                          ? 'is-kan'
                          : opt.type === 'pon'
                            ? 'is-pon'
                            : 'is-chi'
                    }`}
                    onClick={() => onClaim(opt)}
                  >
                    {opt.type === 'ron'
                      ? '荣和胡牌！'
                      : opt.type === 'pon'
                        ? '碰'
                        : opt.type === 'minkan'
                          ? '明杠'
                          : opt.comboLabel ?? '吃'}
                  </button>
                ))}
                <button type="button" className="call-btn is-pass" onClick={() => onClaim('pass')}>
                  过
                </button>
              </>
            )}
          </div>
        )}

        <div className={`player-hand-row ${state.swapMode ? 'is-swap-mode' : ''}`}>
          <div className="player-closed-tiles">
            {viewer.hand.map((tile) => {
              const kind = tileKindIndex(tile.suit, tile.value);
              const isRec = isViewerTurn && tile.material !== 'wild' && recByKind.has(kind);
              return (
                <MahjongTile
                  key={tile.id}
                  tile={tile}
                  size={readOnly ? 'md' : 'lg'}
                  recommended={isRec}
                  badgeText="听"
                  disabled={!isViewerTurn}
                  onClick={() => handleTileAction(tile.id)}
                  onMouseEnter={() => setHoveredKind(kind)}
                  onMouseLeave={() => setHoveredKind(null)}
                />
              );
            })}
          </div>

          {viewer.drawnTile && (
            <div className="player-drawn-slot">
              <MahjongTile
                tile={viewer.drawnTile}
                size={readOnly ? 'md' : 'lg'}
                isDrawn
                recommended={
                  isViewerTurn &&
                  viewer.drawnTile.material !== 'wild' &&
                  recByKind.has(tileKindIndex(viewer.drawnTile.suit, viewer.drawnTile.value))
                }
                badgeText="听"
                disabled={!isViewerTurn}
                onClick={() => handleTileAction(viewer.drawnTile!.id)}
                onMouseEnter={() =>
                  setHoveredKind(
                    tileKindIndex(viewer.drawnTile!.suit, viewer.drawnTile!.value)
                  )
                }
                onMouseLeave={() => setHoveredKind(null)}
              />
            </div>
          )}

          {viewer.openMelds.length > 0 && (
            <div className="player-open-melds">
              {viewer.openMelds.map((om) => (
                <div key={om.id} className="meld-group">
                  {om.tiles.map((t, i) => (
                    <MahjongTile
                      key={t.id}
                      tile={t}
                      size="sm"
                      faceDown={!godView && om.type === 'ankan' && (i === 0 || i === 3)}
                    />
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
