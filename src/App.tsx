import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BellOff,
  BookOpen,
  Coins,
  Eye,
  EyeOff,
  Globe,
  Home,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  ClaimOption,
  GameComplexity,
  MahjongTableState,
  SeatConfig,
  SelfKanOption,
} from './engine/types';
import type { OnlineRoomSnapshot, OnlineSoundEvent } from './engine/onlineTypes';
import { formatHandTitle, getComplexityPreset } from './engine/complexity';
import {
  advanceShopOrStartNextHand,
  buyTableShopItem,
  confirmHandoff,
  createInitialTableState,
  DEFAULT_SEAT_CONFIGS,
  getHumanSeats,
  getSeatSelfActions,
  playerDeclareSelfKan,
  playerDeclareTsumo,
  playerDiscardTile,
  playerRespondClaim,
  playerToggleSwapMode,
  playerUseSwapSkill,
  playerUseTargetedSwap,
  proceedAfterSettlement,
  rerollTableShop,
  sellPlayerTalisman,
  stepAiTurn,
} from './engine/table';
import { LobbyScreen } from './components/LobbyScreen';
import { MahjongTable } from './components/MahjongTable';
import { SettlementModal } from './components/SettlementModal';
import { BigHandOverlay, classifyBigHand } from './components/BigHandOverlay';
import { TableShopModal } from './components/TableShopModal';
import { TableRulesModal } from './components/TableRulesModal';
import { ReplayTheaterModal } from './components/ReplayTheaterModal';
import { OnlineRoomModal } from './components/OnlineRoomModal';
import { CoachToast } from './components/CoachToast';
import { MATERIAL_META } from './engine/tiles';
import { getWaitingKinds } from './engine/handEval';
import {
  hasSeenTip,
  isOnboardingMuted,
  markTipSeen,
  resetOnboardingTips,
  setOnboardingMuted,
  type CoachTip,
} from './utils/onboarding';
import { getSavedOnlineSession, OnlineClient } from './utils/onlineClient';
import { sound } from './utils/sound';

function playOnlineSound(ev: OnlineSoundEvent | undefined, isMe: boolean) {
  if (!ev) return;
  if (ev === 'tile_self') sound.playTileClick(isMe);
  else if (ev === 'tile_other') sound.playTileClick(false);
  else if (ev === 'shuffle') sound.playSwapShuffle();
  else if (ev === 'coin') sound.playCoin();
  else sound.playCallAction(ev);
}

export default function App() {
  const [screen, setScreen] = useState<'lobby' | 'table'>('lobby');
  const [seatConfigs, setSeatConfigs] = useState<SeatConfig[]>(DEFAULT_SEAT_CONFIGS);
  const [complexity, setComplexity] = useState<GameComplexity>('standard');
  const [state, setState] = useState<MahjongTableState>(() =>
    createInitialTableState(DEFAULT_SEAT_CONFIGS, 'standard')
  );
  const [muted, setMuted] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [showReplay, setShowReplay] = useState(false);
  const [hasReplay, setHasReplay] = useState(false);

  // 0 真人观战控制
  const [spectatePaused, setSpectatePaused] = useState(false);
  const [spectateSpeed, setSpectateSpeed] = useState(1);
  const [godView, setGodView] = useState(true);

  // 全桌大牌「炸弹/王炸」特效广播状态（确保每局大牌先全屏炸场再进 Balatro 算分，且支持重播）
  const [playedBigHandKey, setPlayedBigHandKey] = useState<string | null>(null);
  const [replayBombNonce, setReplayBombNonce] = useState(0);
  // 玩家搓牌体验快捷开关：免吃 / 免碰 / 免杠 分项独立控制（铁律永不跳过荣和）与柔和震屏
  const [autoPassChi, setAutoPassChi] = useState(false);
  const [autoPassPon, setAutoPassPon] = useState(false);
  const [autoPassKan, setAutoPassKan] = useState(false);
  const [reducedShake, setReducedShake] = useState(false);

  // 「遇新即教」小丑微气泡状态（不占牌桌，首次遇新机制才轻轻滑出 1 次）
  const [activeCoachTip, setActiveCoachTip] = useState<CoachTip | null>(null);
  const [tipsResetNonce, setTipsResetNonce] = useState(0);

  // 🌐 在线联机房间状态（WebSocket 权威同步）
  const initialRoomParam = useMemo(() => {
    try {
      return new URLSearchParams(window.location.search).get('room')?.replace(/\D/g, '') ?? '';
    } catch {
      return '';
    }
  }, []);
  const [isOnlineMode, setIsOnlineMode] = useState(false);
  const [showOnlineModal, setShowOnlineModal] = useState(Boolean(initialRoomParam));
  const [onlineConnStatus, setOnlineConnStatus] = useState<'disconnected' | 'connecting' | 'connected'>('disconnected');
  const [onlineRoom, setOnlineRoom] = useState<OnlineRoomSnapshot | null>(null);
  const [onlineError, setOnlineError] = useState<string | null>(null);
  const onlineClientRef = useRef<OnlineClient | null>(null);

  useEffect(() => {
    const client = new OnlineClient({
      onStatusChange: (st) => setOnlineConnStatus(st),
      onError: (msg) => setOnlineError(msg),
      onRoomClosed: (reason) => {
        setOnlineError(reason);
        setOnlineRoom(null);
        setIsOnlineMode(false);
        setScreen('lobby');
      },
      onRoomJoined: ({ room, state: nextState }) => {
        setOnlineError(null);
        setOnlineRoom(room);
        setIsOnlineMode(true);
        if (nextState) {
          setState(nextState);
          setShowOnlineModal(false);
          setScreen('table');
        } else {
          setShowOnlineModal(true);
        }
      },
      onRoomState: ({ room, state: nextState, soundEvent, soundActorSeat }) => {
        setOnlineRoom(room);
        if (nextState) {
          setState(nextState);
          setIsOnlineMode(true);
          setShowOnlineModal(false);
          setScreen('table');
          playOnlineSound(soundEvent, soundActorSeat === room.yourSeat);
        }
      },
    });
    onlineClientRef.current = client;

    // 若本标签页刚断线刷新，自动尝试用 sessionStorage 里的 token 重连回原房间原座位
    const saved = getSavedOnlineSession();
    if (saved && !initialRoomParam) {
      client.joinRoom(saved.code, saved.name, saved.avatar, saved.token);
    }

    return () => {
      client.leaveRoom();
    };
  }, [initialRoomParam]);

  useEffect(() => {
    fetch('/ai-replay.json', { method: 'HEAD' })
      .then((res) => setHasReplay(res.ok))
      .catch(() => setHasReplay(false));
  }, [showReplay]);

  const humanCount = useMemo(() => getHumanSeats(state.seats).length, [state.seats]);
  const isZeroHuman = humanCount === 0;

  // AI 自动步进定时器（仅本地单机/同机模式运行；联机模式由服务端权威驱动）
  useEffect(() => {
    if (isOnlineMode) return;
    if (screen !== 'table') return;
    if (state.phase !== 'ai_thinking') return;
    if (isZeroHuman && spectatePaused) return;
    if (state.handoffToSeat !== null) return;

    const baseDelay = isZeroHuman ? 560 / spectateSpeed : 480;
    const timer = window.setTimeout(() => {
      setState((prev) => {
        if (prev.phase !== 'ai_thinking') return prev;
        const next = stepAiTurn(prev);
        if (next.callBanner && next.callBanner.timestamp !== prev.callBanner?.timestamp) {
          sound.playCallAction(next.callBanner.tone);
        } else if (next.lastDiscard?.tile.id !== prev.lastDiscard?.tile.id) {
          sound.playTileClick(false);
        }
        return next;
      });
    }, baseDelay);
    return () => window.clearTimeout(timer);
  }, [
    isOnlineMode,
    screen,
    state.phase,
    state.currentSeat,
    state.wall.length,
    state.pendingAiDiscard,
    state.actionLog,
    state.handoffToSeat,
    isZeroHuman,
    spectatePaused,
    spectateSpeed,
  ]);

  const selfActions = useMemo(() => {
    if (state.phase !== 'player_turn') return { canTsumo: false, kans: [] };
    const mySeat = isOnlineMode && onlineRoom ? onlineRoom.yourSeat : state.currentSeat;
    if (state.currentSeat !== mySeat) return { canTsumo: false, kans: [] };
    const seat = state.seats[state.currentSeat];
    if (seat.controller !== 'human') return { canTsumo: false, kans: [] };
    return getSeatSelfActions(seat);
  }, [isOnlineMode, onlineRoom, state.phase, state.seats, state.currentSeat]);

  const handleStartMatch = () => {
    if (isOnlineMode) {
      onlineClientRef.current?.leaveRoom();
      setIsOnlineMode(false);
      setOnlineRoom(null);
    }
    sound.playSwapShuffle();
    const initial = createInitialTableState(seatConfigs, complexity);
    setState(initial);
    setSpectatePaused(false);
    setScreen('table');
  };

  const handleDiscard = (tileId: string) => {
    if (isOnlineMode) {
      onlineClientRef.current?.sendAction({ action: 'discard', tileId });
      return;
    }
    sound.playTileClick(true);
    setState((prev) => {
      const next = playerDiscardTile(prev, tileId);
      if (next.callBanner && next.callBanner.timestamp !== prev.callBanner?.timestamp) {
        sound.playCallAction(next.callBanner.tone);
      }
      return next;
    });
  };

  const handleClaim = (choice: ClaimOption | 'pass') => {
    if (isOnlineMode) {
      if (choice === 'pass') {
        onlineClientRef.current?.sendAction({ action: 'claim', pass: true });
      } else {
        onlineClientRef.current?.sendAction({ action: 'claim', claimId: choice.id });
      }
      return;
    }
    if (choice !== 'pass') {
      sound.playCallAction(
        choice.type === 'ron' ? 'win' : choice.type === 'minkan' ? 'kan' : choice.type
      );
    }
    setState((prev) => playerRespondClaim(prev, choice));
  };

  const handleTsumo = () => {
    if (isOnlineMode) {
      onlineClientRef.current?.sendAction({ action: 'tsumo' });
      return;
    }
    sound.playCallAction('win');
    setState((prev) => playerDeclareTsumo(prev));
  };

  const handleSelfKan = (kan: SelfKanOption) => {
    if (isOnlineMode) {
      onlineClientRef.current?.sendAction({ action: 'self_kan', kanId: kan.id });
      return;
    }
    sound.playCallAction('kan');
    setState((prev) => playerDeclareSelfKan(prev, kan));
  };

  const handleToggleSwap = () => {
    if (isOnlineMode) {
      onlineClientRef.current?.sendAction({ action: 'toggle_swap' });
      return;
    }
    sound.playTileClick(false);
    setState((prev) => playerToggleSwapMode(prev));
  };

  const handleUseSwapSkill = (tileId: string) => {
    if (isOnlineMode) {
      onlineClientRef.current?.sendAction({ action: 'swap', tileId });
      return;
    }
    sound.playCallAction('skill');
    setState((prev) => playerUseSwapSkill(prev, tileId));
  };

  const handleUseTargetedSwap = (tileId: string, targetSuit: 'm' | 'p' | 's') => {
    if (isOnlineMode) {
      onlineClientRef.current?.sendAction({ action: 'targeted_swap', tileId, targetSuit });
      return;
    }
    sound.playCallAction('skill');
    setState((prev) => playerUseTargetedSwap(prev, tileId, targetSuit));
  };

  const handleRestart = () => {
    if (isOnlineMode) {
      onlineClientRef.current?.sendAction({ action: 'rematch' });
      return;
    }
    sound.playSwapShuffle();
    setState(createInitialTableState(seatConfigs, complexity));
    setSpectatePaused(false);
  };

  const handleBackToLobby = () => {
    if (isOnlineMode) {
      onlineClientRef.current?.leaveRoom();
      setIsOnlineMode(false);
      setOnlineRoom(null);
    }
    setScreen('lobby');
  };

  const handleToggleMute = () => {
    const next = !muted;
    sound.muted = next;
    setMuted(next);
  };

  const rankedSeats = useMemo(
    () => state.seats.slice().sort((a, b) => b.points - a.points),
    [state.seats]
  );

  const bigHandMeta = useMemo(() => {
    if (state.phase !== 'hand_settlement' || !state.settlement) return null;
    return classifyBigHand(state.settlement, state.seats, state.complexity);
  }, [state.phase, state.settlement, state.seats, state.complexity]);

  // 渐进式「遇新即教」触发器：按真实交互节点按需弹出 1~2 行小丑微气泡，每条终身只教 1 次
  useEffect(() => {
    if (screen !== 'table' || isZeroHuman || state.handoffToSeat !== null) return;
    if (isOnboardingMuted()) return;

    const triggerTip = (tip: CoachTip) => {
      if (hasSeenTip(tip.key)) return;
      markTipSeen(tip.key);
      setActiveCoachTip(tip);
    };

    const viewerIdx = state.activeHumanSeat ?? 0;
    const me = state.seats[viewerIdx];
    if (!me || me.controller !== 'human') return;

    if (state.phase === 'shop') {
      triggerTip({
        key: 'first_shop',
        title: '神秘雀摊小贴士',
        body: '每留 $5 下局白赚 +$1 利息（最高 $5）；护身符从左到右触发，鼠标悬停卡片随时看联动与冲突！',
        accent: 'gold',
      });
      return;
    }

    if (state.phase === 'hand_settlement' && state.settlement && state.settlement.kind !== 'draw') {
      triggerTip({
        key: 'first_settlement',
        title: '小丑算分 = 底分 × 倍率',
        body: '胡牌后会按牌面材质与护身符连击叠出 +底分 与 ×倍率；可点上方 1×/2× 调速或直接跳过。',
        accent: 'purple',
      });
      return;
    }

    if (state.phase === 'claim_prompt' && state.claimSeat === viewerIdx) {
      triggerTip({
        key: 'first_claim',
        title: '吃 / 碰 / 杠选择',
        body: '吃碰可提速且首碰 +$1，但会破门清；嫌老弹窗可在顶栏独立点亮【免吃 / 免碰 / 免杠】（绝不漏胡）。',
        accent: 'blue',
      });
      return;
    }

    if (state.phase === 'player_turn' && state.currentSeat === viewerIdx) {
      const closed = me.drawnTile ? [...me.hand, me.drawnTile] : me.hand;
      const specialTile = closed.find((t) => t.material !== 'normal');
      if (specialTile && !hasSeenTip('first_special_tile')) {
        const m = MATERIAL_META[specialTile.material];
        triggerTip({
          key: 'first_special_tile',
          title: `摸到发光牌：${m.name}！`,
          body: `${m.name}效果：${m.desc}。以后鼠标移到任何发光牌或护身符上都会立刻浮出小卡片！`,
          accent: 'purple',
        });
        return;
      }

      if (getWaitingKinds(me.hand, me.openMelds).length > 0 && !hasSeenTip('first_tenpai')) {
        triggerTip({
          key: 'first_tenpai',
          title: '听牌啦！',
          body: '下方绿胶囊显示每张听口的明面未见数，灰线代表已绝张；胡牌时还会预告能否引爆 💣炸弹/🚀王炸！',
          accent: 'red',
        });
        return;
      }

      if (!hasSeenTip('first_turn')) {
        triggerTip({
          key: 'first_turn',
          title: '轻松开搓！',
          body: '单击任意手牌打出；带绿标「听」的牌切掉就能直接听牌。手牌卡手时点右下角【偷天换日】可免费换牌！',
          accent: 'gold',
        });
      }
    }
  }, [
    screen,
    isZeroHuman,
    state.phase,
    state.currentSeat,
    state.claimSeat,
    state.activeHumanSeat,
    state.handoffToSeat,
    state.seats,
    state.settlement,
    tipsResetNonce,
  ]);

  // 微气泡 8 秒自动淡出，不强行阻塞操作
  useEffect(() => {
    if (!activeCoachTip) return;
    const t = window.setTimeout(() => setActiveCoachTip(null), 8500);
    return () => window.clearTimeout(t);
  }, [activeCoachTip]);

  // 开启「免吃/免碰/免杠」时：仅当当前全部候选鸣牌均被屏蔽且不包含荣和时自动点过！
  useEffect(() => {
    if (screen !== 'table') return;
    if (!autoPassChi && !autoPassPon && !autoPassKan) return;
    if (state.phase !== 'claim_prompt' || state.claimSeat === null) return;
    if (state.handoffToSeat !== null) return;
    if (state.pendingClaims.some((c) => c.type === 'ron')) return;
    const allSuppressed = state.pendingClaims.every(
      (c) =>
        (c.type === 'chi' && autoPassChi) ||
        (c.type === 'pon' && autoPassPon) ||
        (c.type === 'minkan' && autoPassKan)
    );
    if (!allSuppressed) return;
    if (isOnlineMode && onlineRoom && state.claimSeat !== onlineRoom.yourSeat) return;
    const t = window.setTimeout(() => {
      if (isOnlineMode) {
        onlineClientRef.current?.sendAction({ action: 'claim', pass: true });
        return;
      }
      setState((prev) => {
        if (prev.phase !== 'claim_prompt' || prev.pendingClaims.some((c) => c.type === 'ron')) {
          return prev;
        }
        return playerRespondClaim(prev, 'pass');
      });
    }, 90);
    return () => window.clearTimeout(t);
  }, [
    isOnlineMode,
    onlineRoom,
    screen,
    autoPassChi,
    autoPassPon,
    autoPassKan,
    state.phase,
    state.claimSeat,
    state.pendingClaims,
    state.handoffToSeat,
  ]);

  if (screen === 'lobby') {
    return (
      <>
        <LobbyScreen
          configs={seatConfigs}
          complexity={complexity}
          hasReplay={hasReplay}
          onChangeConfigs={setSeatConfigs}
          onChangeComplexity={setComplexity}
          onStartMatch={handleStartMatch}
          onOpenReplay={() => setShowReplay(true)}
          onOpenOnline={() => {
            setOnlineError(null);
            setShowOnlineModal(true);
            onlineClientRef.current?.connect();
          }}
        />
        {showOnlineModal && (
          <OnlineRoomModal
            connectionStatus={onlineConnStatus}
            room={onlineRoom}
            errorText={onlineError}
            initialRoomCode={initialRoomParam}
            defaultComplexity={complexity}
            onCreateRoom={(name, avatar, comp, humans) => {
              setOnlineError(null);
              onlineClientRef.current?.createRoom(name, avatar, comp, humans);
            }}
            onJoinRoom={(code, name, avatar) => {
              setOnlineError(null);
              onlineClientRef.current?.joinRoom(code, name, avatar);
            }}
            onUpdateConfig={(opts) => onlineClientRef.current?.updateRoomConfig(opts)}
            onStartMatch={() => onlineClientRef.current?.startMatch(true)}
            onLeaveRoom={() => {
              onlineClientRef.current?.leaveRoom();
              setOnlineRoom(null);
              setIsOnlineMode(false);
            }}
            onClose={() => setShowOnlineModal(false)}
          />
        )}
        {showReplay && <ReplayTheaterModal onClose={() => setShowReplay(false)} />}
      </>
    );
  }

  const viewerSeat = state.activeHumanSeat ?? 0;
  const activePreset = getComplexityPreset(state.complexity);

  const bigHandKey =
    bigHandMeta && state.settlement
      ? `${state.handNumber}_${state.settlement.winnerSeat}_${state.settlement.scoreResult?.totalScore ?? 0}_${replayBombNonce}`
      : null;

  const showBigHandOverlay = Boolean(bigHandMeta && bigHandKey && playedBigHandKey !== bigHandKey);

  return (
    <div
      className={`table-root ${
        showBigHandOverlay && !reducedShake ? `is-bomb-shaking tier-${bigHandMeta?.tier}` : ''
      }`}
    >
      <header className="top-bar">
        <div className="brand-group">
          <div className="brand-logo">🀄</div>
          <div>
            <h1 className="brand-title">小丑麻将</h1>
            <span className="brand-sub">
              {activePreset.icon} {activePreset.name} · {humanCount} 真人 {4 - humanCount} 人机
            </span>
          </div>
        </div>

        <div className="hud-stats">
          {isOnlineMode && onlineRoom && (
            <div className="hud-pill is-online" title="在线联机房间，各自视角独立防偷看">
              <Globe size={13} />
              <span>房 {onlineRoom.code}</span>
            </div>
          )}
          <div className="hud-pill is-wins">
            <Trophy size={14} />
            <span>
              {formatHandTitle(state.handNumber)}（{state.handNumber}/{state.maxHands}）
            </span>
          </div>

          {!isZeroHuman ? (
            <>
              <div className="hud-pill is-round">
                <span>{state.seats[viewerSeat].name}</span>
                <strong>{state.seats[viewerSeat].points.toLocaleString()}</strong>
              </div>
              <div className="hud-pill is-gold">
                <Coins size={14} />
                <span>${state.seats[viewerSeat].gold}</span>
              </div>
            </>
          ) : (
            <div className="spectate-bar">
              <button
                type="button"
                className="spec-btn"
                onClick={() => setSpectatePaused((p) => !p)}
              >
                {spectatePaused ? <Play size={13} /> : <Pause size={13} />}
                {spectatePaused ? '继续' : '暂停'}
              </button>
              {[1, 2, 4].map((sp) => (
                <button
                  key={sp}
                  type="button"
                  className={`spec-btn ${spectateSpeed === sp ? 'is-active' : ''}`}
                  onClick={() => setSpectateSpeed(sp)}
                >
                  {sp}x
                </button>
              ))}
              <button
                type="button"
                className={`spec-btn ${godView ? 'is-god' : ''}`}
                onClick={() => setGodView((v) => !v)}
              >
                {godView ? <Eye size={13} /> : <EyeOff size={13} />}
                上帝视角
              </button>
            </div>
          )}
        </div>

        <div className="top-actions">
          {!isZeroHuman && (
            <div className="call-mute-group" title="独立开关自动跳过吃/碰/明杠弹窗（绝不跳过荣和胡牌）">
              <BellOff size={12} className="cmg-icon" />
              <button
                type="button"
                className={`cmg-btn ${autoPassChi ? 'is-on' : ''}`}
                onClick={() => setAutoPassChi((v) => !v)}
              >
                免吃
              </button>
              <button
                type="button"
                className={`cmg-btn ${autoPassPon ? 'is-on' : ''}`}
                onClick={() => setAutoPassPon((v) => !v)}
              >
                免碰
              </button>
              <button
                type="button"
                className={`cmg-btn ${autoPassKan ? 'is-on' : ''}`}
                onClick={() => setAutoPassKan((v) => !v)}
              >
                免杠
              </button>
            </div>
          )}
          <button
            type="button"
            className={`tool-btn ${reducedShake ? 'is-toggle-on' : ''}`}
            onClick={() => setReducedShake((v) => !v)}
            title="开启后弱化炸弹/王炸时的屏幕强震动，保留完整特效画面"
          >
            <Sparkles size={14} /> {reducedShake ? '柔震' : '强震'}
          </button>
          <button
            type="button"
            className="tool-btn"
            onClick={handleBackToLobby}
            title={isOnlineMode ? '退出联机房间并返回大厅' : '返回大厅重新选座'}
          >
            <Home size={14} /> {isOnlineMode ? '退房' : '大厅'}
          </button>
          <button
            type="button"
            className="tool-btn"
            onClick={() => setShowRules(true)}
            title="30 秒速查指南、材质与番型图鉴"
          >
            <BookOpen size={14} /> 指南
          </button>
          <button
            type="button"
            className="tool-btn icon-only"
            onClick={handleToggleMute}
            title={muted ? '开启音效' : '静音'}
          >
            {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>
          <button
            type="button"
            className="tool-btn icon-only"
            onClick={handleRestart}
            title="重新开局"
          >
            <RotateCcw size={15} />
          </button>
        </div>
      </header>

      <MahjongTable
        state={state}
        selfActions={selfActions}
        godView={isZeroHuman && godView}
        onDiscard={handleDiscard}
        onClaim={handleClaim}
        onTsumo={handleTsumo}
        onSelfKan={handleSelfKan}
        onToggleSwapMode={handleToggleSwap}
        onUseSwapSkill={handleUseSwapSkill}
        onUseTargetedSwap={handleUseTargetedSwap}
      />

      {/* 多真人防偷看交接遮罩 */}
      {state.handoffToSeat !== null && (
        <div className="modal-backdrop handoff-backdrop">
          <div className="handoff-card">
            <ShieldCheck size={42} className="handoff-icon" />
            <h2>防偷看交接屏</h2>
            <p>
              请将屏幕交给{' '}
              <strong>
                {state.seats[state.handoffToSeat].avatar}{' '}
                {state.seats[state.handoffToSeat].name}
              </strong>
              ，确认其他人不要偷看后点击亮牌继续！
            </p>
            <button
              type="button"
              className="btn-gold"
              onClick={() => {
                sound.playTileClick(true);
                setState((prev) => confirmHandoff(prev));
              }}
            >
              我是 {state.seats[state.handoffToSeat].name}，亮牌接管！
            </button>
          </div>
        </div>
      )}

      {/* 全桌大牌「炸弹 / 王炸」广播特效（牌桌全员震撼目击） */}
      {showBigHandOverlay && bigHandMeta && bigHandKey && (
        <BigHandOverlay
          key={bigHandKey}
          meta={bigHandMeta}
          onFinish={() => setPlayedBigHandKey(bigHandKey)}
        />
      )}

      {state.phase === 'hand_settlement' && state.settlement && !showBigHandOverlay && (
        <SettlementModal
          settlement={state.settlement}
          seats={state.seats}
          handNumber={state.handNumber}
          maxHands={state.maxHands}
          complexity={state.complexity}
          reducedShake={reducedShake}
          waitingReady={
            Boolean(isOnlineMode && onlineRoom && onlineRoom.settlementReadySeats.includes(onlineRoom.yourSeat))
          }
          waitingLabel={
            isOnlineMode && onlineRoom
              ? `已准备，等待好友 (${onlineRoom.settlementReadySeats.length}/${
                  onlineRoom.seats.filter((s) => s.isHumanSlot && s.connected).length
                })…`
              : undefined
          }
          onContinue={() => {
            sound.playCoin();
            setPlayedBigHandKey(null);
            if (isOnlineMode) {
              onlineClientRef.current?.sendAction({ action: 'settlement_ready' });
            } else {
              setState((prev) => proceedAfterSettlement(prev));
            }
          }}
          onReplayBigHand={
            bigHandMeta
              ? () => {
                  setReplayBombNonce((n) => n + 1);
                }
              : undefined
          }
        />
      )}

      {state.phase === 'shop' && (
        <TableShopModal
          state={state}
          waitingReady={
            Boolean(isOnlineMode && onlineRoom && onlineRoom.shopReadySeats.includes(onlineRoom.yourSeat))
          }
          waitingLabel={
            isOnlineMode && onlineRoom
              ? `已选好，等待好友 (${onlineRoom.shopReadySeats.length}/${
                  onlineRoom.seats.filter((s) => s.isHumanSlot && s.connected).length
                })…`
              : undefined
          }
          onBuy={(id) => {
            if (isOnlineMode) {
              onlineClientRef.current?.sendAction({ action: 'shop_buy', itemId: id });
            } else {
              sound.playCoin();
              setState((prev) => buyTableShopItem(prev, id));
            }
          }}
          onReroll={() => {
            if (isOnlineMode) {
              onlineClientRef.current?.sendAction({ action: 'shop_reroll' });
            } else {
              sound.playSwapShuffle();
              setState((prev) => rerollTableShop(prev));
            }
          }}
          onSellTalisman={(id) => {
            if (isOnlineMode) {
              onlineClientRef.current?.sendAction({ action: 'shop_sell', talismanId: id });
            } else {
              sound.playCoin();
              setState((prev) => sellPlayerTalisman(prev, id));
            }
          }}
          onNextHand={() => {
            if (isOnlineMode) {
              sound.playCoin();
              onlineClientRef.current?.sendAction({ action: 'shop_ready' });
            } else {
              sound.playSwapShuffle();
              setState((prev) => advanceShopOrStartNextHand(prev));
            }
          }}
        />
      )}

      {state.phase === 'match_end' && (
        <div className="modal-backdrop">
          <div className="end-panel">
            <div className="end-icon">
              {rankedSeats[0].controller === 'human' ? '👑' : '🏁'}
            </div>
            <h2>本场冠军：{rankedSeats[0].name}</h2>
            <div className="rank-table">
              {rankedSeats.map((s, idx) => (
                <div key={s.seat} className={`rank-row ${s.controller === 'human' ? 'is-me' : ''}`}>
                  <span className="rank-no">{idx + 1} 位</span>
                  <span className="rank-name">
                    {s.avatar} {s.name}
                  </span>
                  <strong className="rank-pts">{s.points.toLocaleString()} 点</strong>
                </div>
              ))}
            </div>
            <div className="end-actions">
              <button type="button" className="btn-secondary" onClick={handleBackToLobby}>
                <Home size={15} /> {isOnlineMode ? '退出房间' : '返回大厅'}
              </button>
              {(!isOnlineMode || onlineRoom?.yourSeat === onlineRoom?.hostSeat) && (
                <button type="button" className="btn-gold" onClick={handleRestart}>
                  <RotateCcw size={16} /> 再开一局
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {showRules && (
        <TableRulesModal
          yakuLevels={state.yakuLevels}
          complexity={state.complexity}
          onResetTips={() => {
            resetOnboardingTips();
            setTipsResetNonce((n) => n + 1);
          }}
          onClose={() => setShowRules(false)}
        />
      )}
      {showReplay && <ReplayTheaterModal onClose={() => setShowReplay(false)} />}

      {/* 渐进式「遇新即教」小丑微气泡（平时 0 占位，不挡手牌与牌河） */}
      {activeCoachTip && (
        <CoachToast
          tip={activeCoachTip}
          onDismiss={() => setActiveCoachTip(null)}
          onMuteAll={() => {
            setOnboardingMuted(true);
            setActiveCoachTip(null);
          }}
        />
      )}
    </div>
  );
}
