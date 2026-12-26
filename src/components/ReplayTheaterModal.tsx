import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Eye,
  EyeOff,
  Film,
  Flame,
  Pause,
  Play,
  Radio,
  Sparkles,
  X,
} from 'lucide-react';
import type { AiMatchReplay } from '../engine/types';
import { MahjongTable } from './MahjongTable';
import { BigHandOverlay, classifyBigHand } from './BigHandOverlay';
import { SettlementModal } from './SettlementModal';

interface ReplayTheaterModalProps {
  onClose: () => void;
}

export const ReplayTheaterModal: React.FC<ReplayTheaterModalProps> = ({ onClose }) => {
  const [replay, setReplay] = useState<AiMatchReplay | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'replay' | 'reviews'>('replay');
  const [frameIdx, setFrameIdx] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [followLive, setFollowLive] = useState(true);
  const [speed, setSpeed] = useState<number>(1);
  const [godView, setGodView] = useState(true);
  const [dismissedBombStep, setDismissedBombStep] = useState<number | null>(null);
  const [showFrameSettlement, setShowFrameSettlement] = useState(false);

  // 首次加载 + 直播态自动轮询追更（1.3s 一次）
  useEffect(() => {
    let alive = true;
    let timer: number | undefined;

    const load = async () => {
      try {
        const res = await fetch(`/ai-replay.json?t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) throw new Error('等待 AI 对战生成首帧...');
        const data = (await res.json()) as AiMatchReplay;
        if (!alive) return;
        setError(null);
        setReplay(data);
        if (data.live) {
          setFollowLive((curFollow) => {
            if (curFollow && data.frames.length > 0) {
              setFrameIdx(data.frames.length - 1);
            }
            return curFollow;
          });
          timer = window.setTimeout(load, 1300);
        }
      } catch (err) {
        if (!alive) return;
        setError(err instanceof Error ? err.message : '加载回放失败');
        timer = window.setTimeout(load, 1500);
      }
    };

    load();
    return () => {
      alive = false;
      if (timer) window.clearTimeout(timer);
    };
  }, []);

  // 非直播或关闭追更时，按倍速顺序播放
  useEffect(() => {
    if (!replay || tab !== 'replay' || !playing) return;
    if (replay.live && followLive) return;
    if (frameIdx >= replay.frames.length - 1) {
      if (!replay.live) setPlaying(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setFrameIdx((prev) => Math.min(replay.frames.length - 1, prev + 1));
    }, Math.round(900 / speed));
    return () => window.clearTimeout(timer);
  }, [replay, tab, playing, followLive, frameIdx, speed]);

  const curFrame = replay?.frames[Math.min(frameIdx, Math.max(0, (replay?.frames.length ?? 1) - 1))] ?? null;

  const curFrameBigHand = useMemo(() => {
    if (!curFrame || curFrame.decisionSource !== 'system' || !curFrame.state.settlement) return null;
    return classifyBigHand(curFrame.state.settlement, curFrame.state.seats, curFrame.state.complexity);
  }, [curFrame]);

  const showReplayBomb =
    tab === 'replay' &&
    Boolean(curFrame && curFrameBigHand && dismissedBombStep !== curFrame.step);

  return (
    <div className="modal-backdrop replay-backdrop">
      {showReplayBomb && curFrame && curFrameBigHand && (
        <BigHandOverlay
          key={`replay_bomb_${curFrame.step}`}
          meta={curFrameBigHand}
          onFinish={() => setDismissedBombStep(curFrame.step)}
        />
      )}
      {showFrameSettlement && curFrame?.state.settlement && (
        <SettlementModal
          settlement={curFrame.state.settlement}
          seats={curFrame.state.seats}
          handNumber={curFrame.handNumber}
          maxHands={curFrame.state.maxHands}
          onContinue={() => setShowFrameSettlement(false)}
          onReplayBigHand={
            curFrameBigHand
              ? () => {
                  setShowFrameSettlement(false);
                  setDismissedBombStep(null);
                }
              : undefined
          }
        />
      )}
      <div className="replay-shell">
        <header className="replay-top">
          <div className="replay-title">
            <Film size={19} />
            <div>
              <h2>
                {replay?.live && (
                  <span className="live-dot-pill">
                    <Radio size={12} /> LIVE 直播中
                  </span>
                )}
                {replay?.title ?? '4 大本机 AI 实时对战观战'}
              </h2>
              {replay && (
                <span>
                  {replay.live
                    ? replay.statusText ?? 'AI 正在思考出牌...'
                    : `共 ${replay.handsPlayed} 局 · ${replay.stats.totalTurns} 步操作 · 真实 LLM 决策 ${replay.stats.llmCalls} 次`}
                </span>
              )}
            </div>
          </div>

          <div className="replay-tabs">
            <button
              type="button"
              className={`replay-tab ${tab === 'replay' ? 'is-active' : ''}`}
              onClick={() => setTab('replay')}
            >
              <Film size={14} /> {replay?.live ? '实时观战' : '实战回放'}
            </button>
            <button
              type="button"
              className={`replay-tab ${tab === 'reviews' ? 'is-active' : ''}`}
              onClick={() => setTab('reviews')}
            >
              <ClipboardList size={14} /> 4 位 AI 评测 ({replay?.reviews.length ?? 0})
            </button>
          </div>

          <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭">
            <X size={18} />
          </button>
        </header>

        {error && !replay && <div className="replay-error">{error}</div>}
        {!replay && !error && <div className="replay-loading">正在接入 AI 实时对战牌桌...</div>}

        {replay && tab === 'replay' && curFrame && (
          <div className="replay-stage-wrap">
            <div className="replay-commentary">
              <span className={`src-badge is-${curFrame.decisionSource}`}>
                {curFrame.decisionSource === 'llm'
                  ? '真 AI 推理'
                  : curFrame.decisionSource === 'system'
                    ? '系统播报'
                    : '规则保底'}
              </span>
              <strong>
                [{curFrame.actorName} · {curFrame.modelTag}]
              </strong>
              <span className="rc-action">{curFrame.actionLabel}</span>
              {curFrame.thought && <span className="rc-thought">“{curFrame.thought}”</span>}
              {curFrame.state.settlement && curFrame.state.settlement.kind !== 'draw' && (
                <button
                  type="button"
                  className="replay-bomb-btn"
                  onClick={() => {
                    setPlaying(false);
                    setShowFrameSettlement(true);
                  }}
                >
                  <Sparkles size={12} /> 看算分连击
                </button>
              )}
              {curFrameBigHand && (
                <button
                  type="button"
                  className="replay-bomb-btn"
                  onClick={() => {
                    setPlaying(false);
                    setDismissedBombStep(null);
                  }}
                >
                  <Flame size={12} /> 炸弹特效
                </button>
              )}
            </div>

            <div className="replay-table-box">
              <MahjongTable
                state={curFrame.state}
                selfActions={{ canTsumo: false, kans: [] }}
                godView={godView}
                readOnly
                onDiscard={() => {}}
                onClaim={() => {}}
                onTsumo={() => {}}
                onSelfKan={() => {}}
                onToggleSwapMode={() => {}}
                onUseSwapSkill={() => {}}
              />
            </div>

            <div className="replay-controls">
              <button
                type="button"
                className="ctrl-btn"
                onClick={() => {
                  setFollowLive(false);
                  setPlaying(false);
                  setFrameIdx((i) => Math.max(0, i - 1));
                }}
              >
                <ChevronLeft size={16} />
              </button>
              <button
                type="button"
                className="ctrl-btn is-main"
                onClick={() => {
                  if (replay.live && followLive) {
                    setFollowLive(false);
                    setPlaying(false);
                  } else {
                    if (frameIdx >= replay.frames.length - 1) setFrameIdx(0);
                    setPlaying((p) => !p);
                  }
                }}
              >
                {playing || (replay.live && followLive) ? <Pause size={16} /> : <Play size={16} />}
                {playing || (replay.live && followLive) ? '暂停' : '播放'}
              </button>
              <button
                type="button"
                className="ctrl-btn"
                onClick={() => {
                  setFollowLive(false);
                  setPlaying(false);
                  setFrameIdx((i) => Math.min(replay.frames.length - 1, i + 1));
                }}
              >
                <ChevronRight size={16} />
              </button>

              {replay.live && (
                <button
                  type="button"
                  className={`ctrl-btn ${followLive ? 'is-live-follow' : ''}`}
                  onClick={() => {
                    setFollowLive(true);
                    setPlaying(true);
                    setFrameIdx(replay.frames.length - 1);
                  }}
                >
                  <Radio size={13} /> {followLive ? '正在追直播' : '回到最新'}
                </button>
              )}

              <input
                type="range"
                min={0}
                max={Math.max(0, replay.frames.length - 1)}
                value={Math.min(frameIdx, Math.max(0, replay.frames.length - 1))}
                onChange={(e) => {
                  setFollowLive(false);
                  setPlaying(false);
                  setFrameIdx(Number(e.target.value));
                }}
                className="replay-slider"
              />
              <span className="replay-step-txt">
                {frameIdx + 1} / {replay.frames.length}
              </span>

              <div className="speed-group">
                {[1, 2, 4].map((sp) => (
                  <button
                    key={sp}
                    type="button"
                    className={`speed-btn ${speed === sp ? 'is-active' : ''}`}
                    onClick={() => setSpeed(sp)}
                  >
                    {sp}x
                  </button>
                ))}
              </div>

              <button
                type="button"
                className={`ctrl-btn ${godView ? 'is-god' : ''}`}
                onClick={() => setGodView((v) => !v)}
              >
                {godView ? <Eye size={14} /> : <EyeOff size={14} />}
                {godView ? '上帝视角' : '普通视角'}
              </button>
            </div>
          </div>
        )}

        {replay && tab === 'reviews' && (
          <div className="reviews-body">
            {replay.live && replay.reviews.length === 0 && (
              <div className="replay-loading">
                4 位 AI 正在激战中（已完成 {replay.frames.length} 步），两局打完后将自动生成各自独立评测报告！
              </div>
            )}

            <div className="reviews-stats-row">
              <div className="rstat-card">
                <span>总决策步数</span>
                <strong>{replay.stats.totalTurns}</strong>
              </div>
              <div className="rstat-card">
                <span>真实 LLM 决策</span>
                <strong>{replay.stats.llmCalls}</strong>
              </div>
              <div className="rstat-card">
                <span>吃 / 碰 / 杠 / 换</span>
                <strong>
                  {replay.stats.callsCount.chi} / {replay.stats.callsCount.pon} /{' '}
                  {replay.stats.callsCount.kan} / {replay.stats.callsCount.swap}
                </strong>
              </div>
              <div className="rstat-card">
                <span>胡牌 / 流局</span>
                <strong>
                  {replay.stats.callsCount.win} / {replay.stats.callsCount.draw}
                </strong>
              </div>
            </div>

            {replay.stats.handSummaries.length > 0 && (
              <div className="hand-summaries-box">
                <h4>每局战报摘要</h4>
                <ul>
                  {replay.stats.handSummaries.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="reviews-grid">
              {replay.reviews.map((rev) => (
                <article key={rev.seat} className="review-card">
                  <div className="rev-head">
                    <div>
                      <strong>{rev.name}</strong>
                      <span className="rev-model">{rev.modelTag}</span>
                    </div>
                    <span className="rev-pts">{rev.finalPoints.toLocaleString()} 点</span>
                  </div>
                  <div className="rev-scores">
                    <span>好玩度 {rev.funScore}/10</span>
                    <span>麻将味 {rev.mahjongFeelScore}/10</span>
                    <span>小丑爽感 {rev.roguelikeScore}/10</span>
                  </div>
                  <div className="rev-section">
                    <b>亮点：</b>
                    {rev.highlight}
                  </div>
                  <div className="rev-section is-warn">
                    <b>吐槽：</b>
                    {rev.critique}
                  </div>
                  <div className="rev-section is-idea">
                    <b>建议：</b>
                    {rev.suggestion}
                  </div>
                </article>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
