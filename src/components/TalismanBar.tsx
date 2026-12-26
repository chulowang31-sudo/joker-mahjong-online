import React from 'react';
import { Coins } from 'lucide-react';
import type { TalismanDef } from '../engine/types';
import { tokenizeSemanticText } from '../utils/onboarding';

interface TalismanBarProps {
  talismans: readonly TalismanDef[];
  maxSlots: number;
  activeTalismanId?: string | null;
  activePopText?: string | null;
  activePopTone?: 'chips' | 'mult' | 'xmult' | 'gold';
  allowSell?: boolean;
  onSell?: (id: string) => void;
  compact?: boolean;
}

const RARITY_LABELS: Record<TalismanDef['rarity'], string> = {
  common: '常见',
  rare: '稀有',
  legendary: '传说',
};

export const TalismanBar: React.FC<TalismanBarProps> = ({
  talismans,
  maxSlots,
  activeTalismanId,
  activePopText,
  activePopTone = 'mult',
  allowSell = false,
  onSell,
  compact = false,
}) => {
  const slots = Array.from({ length: maxSlots }, (_, i) => talismans[i] ?? null);

  return (
    <div className={`talisman-bar ${compact ? 'is-compact' : ''}`}>
      {slots.map((tal, idx) => {
        if (!tal) {
          return (
            <div key={`empty_${idx}`} className="talisman-slot is-empty">
              <span className="talisman-empty-text">空槽位</span>
            </div>
          );
        }
        const isActive = activeTalismanId === tal.id;
        const refund = Math.max(2, Math.floor(tal.price / 2));
        const rightTal = slots[idx + 1];
        const tokens = tokenizeSemanticText(tal.desc);
        return (
          <div
            key={`${tal.id}_${idx}`}
            className={`talisman-slot rarity-${tal.rarity} ${isActive ? 'is-active' : ''}`}
          >
            {isActive && activePopText && (
              <div className={`talisman-pop tone-${activePopTone}`}>{activePopText}</div>
            )}
            <div className="talisman-icon">{tal.icon}</div>
            <div className="talisman-info">
              <div className="talisman-name">{tal.name}</div>
              <div className="talisman-tag">{tal.tag}</div>
            </div>
            {allowSell && onSell && (
              <button
                type="button"
                className="talisman-sell-btn"
                onClick={() => onSell(tal.id)}
                title={`出售返还 $${refund}`}
              >
                <Coins size={10} />+{refund}
              </button>
            )}

            {/* Balatro 风格即时语义着色悬停卡（平时 0 占位，悬停 0.08s 浮现） */}
            <div className="rich-hover-card tal-hover-card" role="tooltip">
              <div className="rhc-head">
                <span className="rhc-icon">{tal.icon}</span>
                <strong>{tal.name}</strong>
                <span className={`rarity-pill rarity-${tal.rarity}`}>{RARITY_LABELS[tal.rarity]}</span>
              </div>
              <p className="rhc-desc">
                {tokens.map((tk, i) =>
                  tk.tone ? (
                    <span key={i} className={`sem-tok is-${tk.tone}`}>
                      {tk.text}
                    </span>
                  ) : (
                    <React.Fragment key={i}>{tk.text}</React.Fragment>
                  )
                )}
              </p>
              <div className="rhc-foot">
                <span>第 {idx + 1} 位触发（左→右）</span>
                {tal.id === 'blueprint_mirror' && (
                  <span className="rhc-blueprint">
                    {rightTal && rightTal.id !== 'blueprint_mirror'
                      ? `正复制右侧：${rightTal.name}`
                      : '右侧暂无可复制护身符'}
                  </span>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
};
