import React, { useState } from 'react';
import { BookOpen, RotateCcw, Sparkles, X, Zap } from 'lucide-react';
import type { GameComplexity, YakuId } from '../engine/types';
import { getComplexityPreset } from '../engine/complexity';
import { MATERIAL_META } from '../engine/tiles';
import { getYakuStats, YAKU_CATALOG } from '../engine/scoring';
import { getBigHandThresholds } from './BigHandOverlay';
import { tokenizeSemanticText } from '../utils/onboarding';

interface TableRulesModalProps {
  yakuLevels: Record<YakuId, number>;
  complexity?: GameComplexity;
  onResetTips?: () => void;
  onClose: () => void;
}

type GuideTab = 'quick' | 'mechanics' | 'yaku';

const YAKU_GROUPS: { title: string; badge: string; ids: YakuId[] }[] = [
  {
    title: '常见速胡（容易上手）',
    badge: '入门',
    ids: ['pinghu', 'menzen_tsumo', 'tanyao', 'all_sequences', 'dragon_triplet'],
  },
  {
    title: '进阶大牌（炸弹主力）',
    badge: '💣 高分',
    ids: ['all_triplets', 'seven_pairs', 'pure_straight', 'half_flush', 'rinshan', 'haitei'],
  },
  {
    title: '役满绝杀（直冲王炸）',
    badge: '🚀 顶级',
    ids: ['full_flush', 'big_three_dragons', 'all_honors'],
  },
];

function SemanticLine({ text }: { text: string }) {
  const tokens = tokenizeSemanticText(text);
  return (
    <>
      {tokens.map((tk, i) =>
        tk.tone ? (
          <span key={i} className={`sem-tok is-${tk.tone}`}>
            {tk.text}
          </span>
        ) : (
          <React.Fragment key={i}>{tk.text}</React.Fragment>
        )
      )}
    </>
  );
}

export const TableRulesModal: React.FC<TableRulesModalProps> = ({
  yakuLevels,
  complexity = 'standard',
  onResetTips,
  onClose,
}) => {
  const [tab, setTab] = useState<GuideTab>('quick');
  const [tipsResetDone, setTipsResetDone] = useState(false);
  const preset = getComplexityPreset(complexity);
  const thresholds = getBigHandThresholds(complexity);
  const shownMaterials = preset.activeMaterials;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="info-modal guide-modal" onClick={(e) => e.stopPropagation()}>
        <div className="info-modal-head">
          <h3>
            <BookOpen size={18} /> 速查指南 · {preset.icon} {preset.name}
          </h3>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭">
            <X size={18} />
          </button>
        </div>

        {/* 三分页轻切换：拒绝一整页长文字墙 */}
        <div className="guide-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'quick'}
            className={`guide-tab-btn ${tab === 'quick' ? 'is-active' : ''}`}
            onClick={() => setTab('quick')}
          >
            <Zap size={14} /> 30 秒上手
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'mechanics'}
            className={`guide-tab-btn ${tab === 'mechanics' ? 'is-active' : ''}`}
            onClick={() => setTab('mechanics')}
          >
            <Sparkles size={14} /> 材质与技巧
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'yaku'}
            className={`guide-tab-btn ${tab === 'yaku' ? 'is-active' : ''}`}
            onClick={() => setTab('yaku')}
          >
            <BookOpen size={14} /> 番型算分
          </button>
        </div>

        <div className="rules-body">
          {tab === 'quick' && (
            <div className="guide-quick-wrap">
              <div className="guide-step-grid">
                <div className="guide-step-card">
                  <div className="gsc-num">1</div>
                  <h4>像真麻将一样打</h4>
                  <p>
                    四人各 <strong>25,000 点</strong>打 <strong>{preset.maxHands} 局</strong>。单击切牌，绿标「听」代表切掉就听牌；荣和点炮全赔，自摸三家均摊。
                  </p>
                </div>
                <div className="guide-step-card">
                  <div className="gsc-num">2</div>
                  <h4>蓝底分 × 红倍率</h4>
                  <p>
                    胡牌时按「<span className="sem-tok is-chips">底分</span> ×{' '}
                    <span className="sem-tok is-mult">倍率</span>」连击爆分！局间进神秘雀摊买护身符（最多{' '}
                    <strong>{preset.maxTalismans} 槽</strong>），从左到右依次触发。
                  </p>
                </div>
                <div className="guide-step-card">
                  <div className="gsc-num">3</div>
                  <h4>悬停即看 · 遇新即教</h4>
                  <p>
                    牌桌保持清爽不堆说明：<strong>鼠标滑过发光牌、护身符或高危标</strong>立刻弹出白话解释；首次遇到新机制会自动轻气泡提醒。
                  </p>
                </div>
              </div>

              {/* 本档起炸线与软封顶可视化刻度 */}
              <div className="guide-scale-card">
                <div className="gsc-scale-head">
                  <strong>本档特效与封顶刻度（{preset.name}）</strong>
                  <span>单局上限 {preset.hardCap.toLocaleString()} 点</span>
                </div>
                <div className="gsc-scale-bar">
                  <div className="gsc-mark">
                    <span className="gsc-dot is-bomb" />
                    <strong>💣 {thresholds.bombMin.toLocaleString()}</strong>
                    <small>牌桌炸弹</small>
                  </div>
                  <div className="gsc-line" />
                  <div className="gsc-mark">
                    <span className="gsc-dot is-cap" />
                    <strong>⚖️ {preset.softCapStart.toLocaleString()}</strong>
                    <small>溢出折半</small>
                  </div>
                  <div className="gsc-line" />
                  <div className="gsc-mark">
                    <span className="gsc-dot is-rocket" />
                    <strong>🚀 {thresholds.rocketMin.toLocaleString()}</strong>
                    <small>超级王炸</small>
                  </div>
                </div>
              </div>

              <div className="guide-footer-tip">
                <span>💡 嫌吃/碰老弹窗？顶栏随时独立点亮【免吃 / 免碰 / 免杠】（绝不跳过胡牌）。</span>
                {onResetTips && (
                  <button
                    type="button"
                    className="guide-reset-btn"
                    onClick={() => {
                      onResetTips();
                      setTipsResetDone(true);
                    }}
                  >
                    <RotateCcw size={12} /> {tipsResetDone ? '已重置新手气泡！' : '重新开启新手气泡'}
                  </button>
                )}
              </div>
            </div>
          )}

          {tab === 'mechanics' && (
            <>
              <section>
                <h4>本档特殊材质（{shownMaterials.length} 种 · 牌桌悬停随时可查）</h4>
                <div className="material-legend">
                  {shownMaterials.map((mat) => {
                    const m = MATERIAL_META[mat];
                    return (
                      <div key={mat} className="legend-item">
                        <span className={`mj-mat-badge static mj-mat-badge-${mat}`}>{m.shortTag}</span>
                        <div>
                          <strong>{m.name}</strong>
                          <div className="legend-desc">
                            <SemanticLine text={m.desc} />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              <section>
                <h4>四大实用技巧</h4>
                <div className="guide-tips-grid">
                  <div className="gt-item">
                    <strong>💰 留钱吃利息</strong>
                    <p>每留 <span className="sem-tok is-gold">$5</span> 下局自动多生 <span className="sem-tok is-gold">+$1</span> 利息（最高 $5），买牌/换牌前留意是否跨档掉息。</p>
                  </div>
                  <div className="gt-item">
                    <strong>🪄 偷天换日</strong>
                    <p>
                      {preset.swapFreeAll
                        ? `本档每局 ${preset.baseSwapSkills} 次全免费换牌，废字牌直接换掉不坐牢！`
                        : `首换免费；首次定向换万/筒/条仅 $1，适合凑清一色与花色护身符。`}
                    </p>
                  </div>
                  <div className="gt-item">
                    <strong>📣 副露与开杠</strong>
                    <p>每组副露 <span className="sem-tok is-mult">+1 倍率</span>；首碰 <span className="sem-tok is-gold">+$1</span>、首杠 <span className="sem-tok is-gold">+$2</span>，开杠胡牌额外 <span className="sem-tok is-chips">+45 底分</span> · <span className="sem-tok is-mult">×1.35</span>。</p>
                  </div>
                  <div className="gt-item">
                    <strong>🛡️ 防爆与反杀</strong>
                    <p>
                      <span className="sem-tok is-special">金钟护体</span> 格挡 35% 伤害并返 <span className="sem-tok is-gold">+$2</span>；挨大牌扣血也有复仇赏金兜底。
                    </p>
                  </div>
                </div>
              </section>
            </>
          )}

          {tab === 'yaku' && (
            <div className="guide-yaku-groups">
              {YAKU_GROUPS.map((grp) => (
                <section key={grp.title}>
                  <h4>
                    {grp.title} <span className="yaku-grp-pill">{grp.badge}</span>
                  </h4>
                  <div className="yaku-table">
                    {grp.ids.map((id) => {
                      const def = YAKU_CATALOG[id];
                      const lv = yakuLevels[id] ?? 1;
                      const stats = getYakuStats(id, lv);
                      return (
                        <div key={id} className="yaku-table-row">
                          <div>
                            <strong>{def.name}</strong> <span className="yaku-lv-inline">Lv.{lv}</span>
                            <div className="legend-desc">{def.desc}</div>
                          </div>
                          <div className="yaku-table-stat">
                            <span className="stat-c">{stats.chips}</span> ×{' '}
                            <span className="stat-m">{stats.mult}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
