import React, { useState } from 'react';
import {
  Check,
  Copy,
  Crown,
  Globe,
  LogOut,
  Play,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import type { GameComplexity } from '../engine/types';
import type { OnlineRoomSnapshot } from '../engine/onlineTypes';
import { COMPLEXITY_ORDER, COMPLEXITY_PRESETS } from '../engine/complexity';
import { WIND_LABELS } from '../engine/table';

interface OnlineRoomModalProps {
  connectionStatus: 'disconnected' | 'connecting' | 'connected';
  room: OnlineRoomSnapshot | null;
  errorText: string | null;
  initialRoomCode?: string;
  defaultComplexity: GameComplexity;
  onCreateRoom: (name: string, avatar: string, complexity: GameComplexity, targetHumans: 2 | 3 | 4) => void;
  onJoinRoom: (code: string, name: string, avatar: string) => void;
  onUpdateConfig: (opts: { complexity?: GameComplexity; targetHumans?: 2 | 3 | 4 }) => void;
  onStartMatch: () => void;
  onLeaveRoom: () => void;
  onClose: () => void;
}

const AVATAR_CHOICES = ['🐼', '🐯', '🐰', '🐸', '🦊', '🐉', '🐱', '🐻'];

export const OnlineRoomModal: React.FC<OnlineRoomModalProps> = ({
  connectionStatus,
  room,
  errorText,
  initialRoomCode = '',
  defaultComplexity,
  onCreateRoom,
  onJoinRoom,
  onUpdateConfig,
  onStartMatch,
  onLeaveRoom,
  onClose,
}) => {
  const [nickname, setNickname] = useState(() => {
    try {
      return window.localStorage.getItem('jm_online_nick') || '雀神玩家';
    } catch {
      return '雀神玩家';
    }
  });
  const [avatar, setAvatar] = useState('🐼');
  const [complexity, setComplexity] = useState<GameComplexity>(defaultComplexity);
  const [targetHumans, setTargetHumans] = useState<2 | 3 | 4>(2);
  const [joinCode, setJoinCode] = useState(initialRoomCode);
  const [copied, setCopied] = useState(false);

  const persistNick = (val: string) => {
    setNickname(val);
    try {
      window.localStorage.setItem('jm_online_nick', val);
    } catch {
      // ignore
    }
  };

  const inviteUrl = room
    ? `${window.location.origin}${window.location.pathname}?room=${room.code}`
    : '';

  const handleCopyInvite = async () => {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      window.prompt('复制下方邀请链接发给好友：', inviteUrl);
    }
  };

  const isHost = room ? room.yourSeat === room.hostSeat : false;
  const occupiedHumans = room ? room.seats.filter((s) => s.isHumanSlot && s.occupied).length : 0;

  return (
    <div className="modal-backdrop" onClick={room ? undefined : onClose}>
      <div className="info-modal online-modal" onClick={(e) => e.stopPropagation()}>
        <div className="info-modal-head">
          <h3>
            <Globe size={18} /> 在线联机房间 · 异地好友实时开黑
          </h3>
          <div className="online-head-right">
            <span className={`conn-pill is-${connectionStatus}`}>
              {connectionStatus === 'connected' ? <Wifi size={12} /> : <WifiOff size={12} />}
              {connectionStatus === 'connected'
                ? '已连接'
                : connectionStatus === 'connecting'
                  ? '连接中...'
                  : '未连接'}
            </span>
            {!room && (
              <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭">
                <X size={18} />
              </button>
            )}
          </div>
        </div>

        <div className="online-body">
          {errorText && <div className="online-error-banner">⚠️ {errorText}</div>}

          {!room ? (
            <>
              {/* 玩家昵称与头像 */}
              <div className="online-profile-bar">
                <div className="opb-nick">
                  <label htmlFor="online-nick">你的昵称</label>
                  <input
                    id="online-nick"
                    type="text"
                    maxLength={12}
                    value={nickname}
                    onChange={(e) => persistNick(e.target.value)}
                    placeholder="输入昵称"
                  />
                </div>
                <div className="opb-avatars">
                  <span>头像</span>
                  <div className="avatar-row">
                    {AVATAR_CHOICES.map((av) => (
                      <button
                        key={av}
                        type="button"
                        className={`av-btn ${avatar === av ? 'is-active' : ''}`}
                        onClick={() => setAvatar(av)}
                      >
                        {av}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="online-split-grid">
                {/* 创建好友房 */}
                <section className="online-box">
                  <h4>🏠 创建新房间（房主）</h4>
                  <div className="ob-field">
                    <span>真人人数（其余空位自动补 AI 人机）</span>
                    <div className="ob-btn-row">
                      {([2, 3, 4] as const).map((cnt) => (
                        <button
                          key={cnt}
                          type="button"
                          className={`ob-chip ${targetHumans === cnt ? 'is-active' : ''}`}
                          onClick={() => setTargetHumans(cnt)}
                        >
                          {cnt === 4 ? '4 真人' : `${cnt} 真人 + ${4 - cnt} 人机`}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="ob-field">
                    <span>规则复杂度</span>
                    <div className="ob-btn-row">
                      {COMPLEXITY_ORDER.map((id) => {
                        const p = COMPLEXITY_PRESETS[id];
                        return (
                          <button
                            key={id}
                            type="button"
                            className={`ob-chip ${complexity === id ? 'is-active' : ''}`}
                            onClick={() => setComplexity(id)}
                          >
                            {p.icon} {p.name.split(' · ')[0]}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn-gold online-full-btn"
                    onClick={() => onCreateRoom(nickname, avatar, complexity, targetHumans)}
                  >
                    <Users size={16} /> 创建房间并生成邀请链接
                  </button>
                </section>

                {/* 加入好友房 */}
                <section className="online-box">
                  <h4>🔑 加入好友的房间</h4>
                  <p className="ob-tip">
                    输入朋友发来的 4 位房间号，或直接点击邀请链接即可秒进房间，各自看自己的牌、互不偷看！
                  </p>
                  <input
                    type="text"
                    className="room-code-input"
                    maxLength={6}
                    placeholder="输入 4 位房间号，如 4829"
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.replace(/\D/g, ''))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && joinCode.length >= 4) {
                        onJoinRoom(joinCode, nickname, avatar);
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="btn-gold online-full-btn"
                    disabled={joinCode.trim().length < 4}
                    onClick={() => onJoinRoom(joinCode.trim(), nickname, avatar)}
                  >
                    <Play size={16} /> 加入房间入座
                  </button>
                </section>
              </div>
            </>
          ) : (
            /* 等待好友入座房间视图 */
            <div className="online-waiting-wrap">
              <div className="room-code-hero">
                <div>
                  <span className="rch-label">房间号（发给朋友或直接复制链接）</span>
                  <div className="rch-code">{room.code}</div>
                </div>
                <button type="button" className="btn-gold copy-invite-btn" onClick={handleCopyInvite}>
                  {copied ? <Check size={16} /> : <Copy size={16} />}
                  {copied ? '已复制邀请链接！' : '复制邀请链接发给好友'}
                </button>
              </div>

              {isHost && (
                <div className="waiting-host-controls">
                  <div className="whc-row">
                    <span>复杂度：</span>
                    {COMPLEXITY_ORDER.map((id) => {
                      const p = COMPLEXITY_PRESETS[id];
                      return (
                        <button
                          key={id}
                          type="button"
                          className={`ob-chip ${room.complexity === id ? 'is-active' : ''}`}
                          onClick={() => onUpdateConfig({ complexity: id })}
                        >
                          {p.icon} {p.name.split(' · ')[0]}
                        </button>
                      );
                    })}
                  </div>
                  <div className="whc-row">
                    <span>人数配置：</span>
                    {([2, 3, 4] as const).map((cnt) => (
                      <button
                        key={cnt}
                        type="button"
                        className={`ob-chip ${room.targetHumans === cnt ? 'is-active' : ''}`}
                        onClick={() => onUpdateConfig({ targetHumans: cnt })}
                      >
                        {cnt === 4 ? '4 真人' : `${cnt} 真人 + ${4 - cnt} 人机`}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="online-seats-grid">
                {room.seats.map((s) => (
                  <div
                    key={s.seat}
                    className={`os-card ${s.seat === room.yourSeat ? 'is-me' : ''} ${
                      s.isHumanSlot && !s.occupied ? 'is-open-slot' : ''
                    }`}
                  >
                    <div className="os-top">
                      <span className="lsc-wind">{WIND_LABELS[s.seat]}家</span>
                      <span className={`os-badge ${s.isHumanSlot ? (s.occupied ? 'is-ready' : 'is-wait') : 'is-bot'}`}>
                        {!s.isHumanSlot ? 'AI 人机' : s.occupied ? (s.connected ? '● 在线' : '○ 重连中') : '待入座'}
                      </span>
                    </div>
                    <div className="os-main">
                      <span className="os-avatar">{s.avatar}</span>
                      <div>
                        <strong>
                          {s.name}
                          {s.isHost && <Crown size={13} className="host-crown" />}
                          {s.seat === room.yourSeat && <small className="me-tag">（你）</small>}
                        </strong>
                        <div className="os-sub">
                          {!s.isHumanSlot
                            ? '服务器自动托管'
                            : s.occupied
                              ? '独立视角防偷看'
                              : '分享邀请链接给好友加入'}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="online-waiting-footer">
                <button type="button" className="btn-secondary" onClick={onLeaveRoom}>
                  <LogOut size={15} /> 离开房间
                </button>
                {isHost ? (
                  <button type="button" className="btn-gold" onClick={onStartMatch}>
                    <Play size={16} fill="currentColor" />
                    {occupiedHumans >= room.targetHumans
                      ? '全员已就座 · 立即开局！'
                      : `立即开局（${occupiedHumans} 真人 + ${4 - occupiedHumans} 人机）`}
                  </button>
                ) : (
                  <span className="waiting-host-tip">
                    已就座！等待房主（{room.seats[room.hostSeat]?.name}）点击开始对局…
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
