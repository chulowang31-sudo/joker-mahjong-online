import React from 'react';
import { X, BookOpen } from 'lucide-react';
import type { YakuId } from '../engine/types';
import { MATERIAL_META } from '../engine/tiles';
import { getYakuStats, UPGRADABLE_YAKU_IDS, YAKU_CATALOG } from '../engine/scoring';

interface RulesDrawerProps {
  yakuLevels: Record<YakuId, number>;
  onClose: () => void;
}

export const RulesDrawer: React.FC<RulesDrawerProps> = ({ yakuLevels, onClose }) => {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="info-modal" onClick={(e) => e.stopPropagation()}>
        <div className="info-modal-head">
          <h3>
            <BookOpen size={18} /> 极简规则 · 材质图鉴 · 番型等级
          </h3>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭">
            <X size={18} />
          </button>
        </div>

        <div className="rules-body">
          <section>
            <h4>核心玩法（1v1 亮牌对撞）</h4>
            <ul className="rules-list">
              <li>每回合从牌库摸 14 张手牌，你有多次<strong>换牌机会</strong>（每次勾选最多 5 张弃掉补摸）。</li>
              <li>点击牌右上角小锁（或右键）可<strong>锁定关键牌</strong>防止误换。</li>
              <li>达成 <strong>4 组面子（顺子/刻子）+ 1 雀头</strong> 或 <strong>七对子</strong> 即为胡牌；未胡牌也可按“散牌架子”保底算分亮牌。</li>
              <li>每胜 1 场赢取底薪 + 连胜 + 利息金币（每 $5 计 $1 利息，封顶 $5），去商店购买护身符与改牌符咒，赢满 <strong>8 场</strong>通关！</li>
            </ul>
          </section>

          <section>
            <h4>特殊材质牌图鉴</h4>
            <div className="material-legend">
              {(['red', 'gold', 'glass', 'steel', 'wild'] as const).map((mat) => {
                const m = MATERIAL_META[mat];
                return (
                  <div key={mat} className="legend-item">
                    <span className={`mj-mat-badge static mj-mat-badge-${mat}`}>{m.shortTag}</span>
                    <div>
                      <strong>{m.name}</strong>
                      <div className="legend-desc">{m.desc}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section>
            <h4>所有番型与当前等级</h4>
            <div className="yaku-table">
              {UPGRADABLE_YAKU_IDS.map((id) => {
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
        </div>
      </div>
    </div>
  );
};
