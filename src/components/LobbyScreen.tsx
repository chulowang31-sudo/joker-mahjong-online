import React from 'react';
import { Bot, Film, Globe, Play, SlidersHorizontal, User, Users } from 'lucide-react';
import type { AiPersonality, GameComplexity, SeatConfig } from '../engine/types';
import { COMPLEXITY_ORDER, COMPLEXITY_PRESETS } from '../engine/complexity';
import { createPresetSeatConfigs, WIND_LABELS } from '../engine/table';

interface LobbyScreenProps {
  configs: SeatConfig[];
  complexity: GameComplexity;
  hasReplay: boolean;
  onChangeConfigs: (next: SeatConfig[]) => void;
  onChangeComplexity: (next: GameComplexity) => void;
  onStartMatch: () => void;
  onOpenReplay: () => void;
  onOpenOnline: () => void;
}

const PERSONALITY_LABELS: { value: AiPersonality; label: string }[] = [
  { value: 'balanced', label: '顺风均衡' },
  { value: 'triplet', label: '碰碰狂魔' },
  { value: 'flush', label: '一色偏执' },
];

export const LobbyScreen: React.FC<LobbyScreenProps> = ({
  configs,
  complexity,
  hasReplay,
  onChangeConfigs,
  onChangeComplexity,
  onStartMatch,
  onOpenReplay,
  onOpenOnline,
}) => {
  const humanCount = configs.filter((c) => c.controller === 'human').length;
  const activePreset = COMPLEXITY_PRESETS[complexity];

  const updateSeat = (idx: number, patch: Partial<SeatConfig>) => {
    onChangeConfigs(configs.map((c, i) => (i === idx ? { ...c, ...patch } : c)));
  };

  return (
    <div className="lobby-root">
      <div className="lobby-card">
        <header className="lobby-head">
          <div className="lobby-brand">
            <span className="lobby-logo">🀄</span>
            <div>
              <h1>小丑麻将 · {activePreset.maxHands === 8 ? '半庄八局' : '四人东风战'}</h1>
              <p>纯正四人麻将底层 × 小丑牌肉鸽护身符构筑 · 自由调节规则复杂度与人数</p>
            </div>
          </div>
          <div className="lobby-count-pill">
            <Users size={15} />
            <span>
              {humanCount} 真人 · {4 - humanCount} 人机
            </span>
          </div>
        </header>

        {/* 游戏复杂度调节（戴夫酒馆轻度版 ↔ 经典小丑标准版 ↔ 完整小丑牌狂欢版） */}
        <section className="complexity-section">
          <div className="complexity-head">
            <SlidersHorizontal size={15} />
            <strong>游戏复杂度调节</strong>
            <span className="complexity-hint">
              可从类似《潜水员戴夫》的轻松小丑牌，一键渐进切换至完整版《Balatro》深度构筑
            </span>
          </div>
          <div className="complexity-grid">
            {COMPLEXITY_ORDER.map((id) => {
              const p = COMPLEXITY_PRESETS[id];
              const isSelected = complexity === id;
              return (
                <button
                  key={id}
                  type="button"
                  className={`complexity-card tier-${id} ${isSelected ? 'is-selected' : ''}`}
                  onClick={() => onChangeComplexity(id)}
                >
                  <div className="cc-top">
                    <span className="cc-title">
                      <span className="cc-icon">{p.icon}</span>
                      <strong>{p.name}</strong>
                    </span>
                    <span className={`cc-badge tier-${id}`}>{p.badge}</span>
                  </div>
                  <p className="cc-sub">{p.subtitle}</p>
                  <div className="cc-tags">
                    {p.summaryTags.map((tag) => (
                      <span key={tag} className="cc-tag">
                        {tag}
                      </span>
                    ))}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* 快捷人数预设 */}
        <div className="lobby-presets">
          <span className="preset-label">快捷人数：</span>
          {([0, 1, 2, 3, 4] as const).map((cnt) => (
            <button
              key={cnt}
              type="button"
              className={`preset-btn ${humanCount === cnt ? 'is-active' : ''}`}
              onClick={() => onChangeConfigs(createPresetSeatConfigs(cnt))}
            >
              {cnt === 0
                ? '0 真人观战'
                : cnt === 4
                  ? '4 真人同桌'
                  : `${cnt} 真人 + ${4 - cnt} 人机`}
            </button>
          ))}
        </div>

        {/* 4 座位精细配置 */}
        <div className="lobby-seats-grid">
          {configs.map((cfg, idx) => {
            const isHuman = cfg.controller === 'human';
            return (
              <div
                key={cfg.seat}
                className={`lobby-seat-card ${isHuman ? 'is-human' : 'is-bot'}`}
              >
                <div className="lsc-top">
                  <span className="lsc-wind">{WIND_LABELS[cfg.seat]}家</span>
                  <div className="lsc-toggle">
                    <button
                      type="button"
                      className={isHuman ? 'is-active' : ''}
                      onClick={() => updateSeat(idx, { controller: 'human' })}
                    >
                      <User size={12} /> 真人
                    </button>
                    <button
                      type="button"
                      className={!isHuman ? 'is-active' : ''}
                      onClick={() => updateSeat(idx, { controller: 'bot' })}
                    >
                      <Bot size={12} /> 人机
                    </button>
                  </div>
                </div>

                <div className="lsc-profile">
                  <span className="lsc-avatar">{cfg.avatar}</span>
                  <input
                    type="text"
                    maxLength={10}
                    value={cfg.name}
                    onChange={(e) => updateSeat(idx, { name: e.target.value })}
                    className="lsc-name-input"
                    aria-label={`${WIND_LABELS[cfg.seat]}家昵称`}
                  />
                </div>

                {!isHuman ? (
                  <div className="lsc-personality">
                    {PERSONALITY_LABELS.map((p) => (
                      <button
                        key={p.value}
                        type="button"
                        className={`pers-chip ${cfg.personality === p.value ? 'is-active' : ''}`}
                        onClick={() => updateSeat(idx, { personality: p.value })}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="lsc-human-tip">
                    {humanCount >= 2 ? '轮到此位时将弹出防偷看交接屏' : '本机直接操作 · 含听牌助手'}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* 底部动作 */}
        <div className="lobby-footer">
          <div className="lobby-footer-left">
            <button
              type="button"
              className="btn-online-entry"
              onClick={onOpenOnline}
              title="创建或加入 4 位房间号，与异地朋友在各自电脑上 2~4 真人 + AI 实时联机"
            >
              <Globe size={17} />
              <span>在线联机开黑（和好友跨电脑玩）</span>
            </button>
            <button
              type="button"
              className="btn-replay-entry"
              onClick={onOpenReplay}
              title="观看本机 4 大 AI 实战回放与评测意见"
            >
              <Film size={17} />
              <span>{hasReplay ? 'AI 实测回放' : 'AI 回放'}</span>
            </button>
          </div>

          <button type="button" className="btn-gold lobby-start-btn" onClick={onStartMatch}>
            <Play size={18} fill="currentColor" />
            <span>
              {humanCount === 0
                ? `开启 AI 观战（${activePreset.icon} ${activePreset.name.split(' · ')[0]}）`
                : `本地开局（${activePreset.icon} ${activePreset.name.split(' · ')[0]}）`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
