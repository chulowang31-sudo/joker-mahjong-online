import React from 'react';
import { Lock } from 'lucide-react';
import type { Tile } from '../engine/types';
import { MATERIAL_META, tileBaseChips, tileLabel } from '../engine/tiles';
import { tokenizeSemanticText } from '../utils/onboarding';

interface MahjongTileProps {
  tile: Tile;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  faceDown?: boolean;
  selected?: boolean;
  active?: boolean;
  recommended?: boolean;
  isLatestDiscard?: boolean;
  isDrawn?: boolean;
  shattered?: boolean;
  disabled?: boolean;
  badgeText?: string;
  activePopText?: string;
  popTone?: 'chips' | 'mult' | 'xmult' | 'gold' | 'shatter';
  onClick?: () => void;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
  onContextMenu?: (e: React.MouseEvent) => void;
  onToggleLock?: () => void;
  titleOverride?: string;
}

const CN_NUM = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
const HONOR_TEXT = ['', '東', '南', '西', '北', '中', '發', '白'];

function renderPinPips(value: number) {
  const layouts: Record<number, [number, number, string, number][]> = {
    1: [[30, 41, '#dc2626', 14]],
    2: [
      [30, 26, '#15803d', 8.5],
      [30, 56, '#1d4ed8', 8.5],
    ],
    3: [
      [18, 22, '#1d4ed8', 7.2],
      [30, 41, '#dc2626', 7.2],
      [42, 60, '#15803d', 7.2],
    ],
    4: [
      [20, 25, '#1d4ed8', 7.5],
      [40, 25, '#15803d', 7.5],
      [20, 57, '#15803d', 7.5],
      [40, 57, '#1d4ed8', 7.5],
    ],
    5: [
      [18, 23, '#1d4ed8', 6.8],
      [42, 23, '#15803d', 6.8],
      [30, 41, '#dc2626', 7.2],
      [18, 59, '#15803d', 6.8],
      [42, 59, '#1d4ed8', 6.8],
    ],
    6: [
      [20, 20, '#15803d', 6.5],
      [40, 20, '#15803d', 6.5],
      [20, 41, '#dc2626', 6.5],
      [40, 41, '#dc2626', 6.5],
      [20, 62, '#dc2626', 6.5],
      [40, 62, '#dc2626', 6.5],
    ],
    7: [
      [16, 17, '#15803d', 5.8],
      [30, 21, '#15803d', 5.8],
      [44, 25, '#15803d', 5.8],
      [21, 45, '#dc2626', 6.2],
      [39, 45, '#dc2626', 6.2],
      [21, 63, '#dc2626', 6.2],
      [39, 63, '#dc2626', 6.2],
    ],
    8: [
      [21, 16, '#1d4ed8', 5.6],
      [39, 16, '#1d4ed8', 5.6],
      [21, 33, '#1d4ed8', 5.6],
      [39, 33, '#1d4ed8', 5.6],
      [21, 50, '#1d4ed8', 5.6],
      [39, 50, '#1d4ed8', 5.6],
      [21, 67, '#1d4ed8', 5.6],
      [39, 67, '#1d4ed8', 5.6],
    ],
    9: [
      [16, 20, '#1d4ed8', 5.8],
      [30, 20, '#1d4ed8', 5.8],
      [44, 20, '#1d4ed8', 5.8],
      [16, 41, '#dc2626', 5.8],
      [30, 41, '#dc2626', 5.8],
      [44, 41, '#dc2626', 5.8],
      [16, 62, '#15803d', 5.8],
      [30, 62, '#15803d', 5.8],
      [44, 62, '#15803d', 5.8],
    ],
  };

  if (value === 1) {
    return (
      <g>
        <circle cx="30" cy="41" r="17" fill="#fef2f2" stroke="#1e3a8a" strokeWidth="2.5" />
        <circle cx="30" cy="41" r="12" fill="none" stroke="#15803d" strokeWidth="2" strokeDasharray="4 2.2" />
        <circle cx="30" cy="41" r="7.5" fill="#dc2626" />
        <circle cx="30" cy="41" r="3" fill="#fef08a" />
      </g>
    );
  }

  const pips = layouts[value] ?? [];
  return (
    <g>
      {pips.map(([cx, cy, color, r], idx) => (
        <g key={idx}>
          <circle cx={cx} cy={cy} r={r} fill={color} />
          <circle cx={cx} cy={cy} r={r * 0.56} fill="none" stroke="#ffffff" strokeWidth="1.2" />
          <circle cx={cx} cy={cy} r={r * 0.22} fill="#ffffff" />
        </g>
      ))}
    </g>
  );
}

function BambooStick({ x, y, h, color }: { x: number; y: number; h: number; color: string }) {
  return (
    <g>
      <rect x={x - 3} y={y} width={6} height={h} rx={3} fill={color} />
      <rect x={x - 4} y={y + h * 0.45} width={8} height={2.4} rx={1.2} fill="#ffffff" opacity={0.85} />
      <circle cx={x} cy={y + h * 0.25} r={1.2} fill="#ffffff" opacity={0.75} />
      <circle cx={x} cy={y + h * 0.72} r={1.2} fill="#ffffff" opacity={0.75} />
    </g>
  );
}

function renderBamboo(value: number) {
  if (value === 1) {
    // 经典一条简画小雀
    return (
      <g>
        <path
          d="M16 54 C19 42, 27 32, 37 26 C40 24, 44 26, 45 31 C40 31, 36 36, 35 43 C34 52, 28 60, 18 63 Z"
          fill="#15803d"
        />
        <path d="M23 44 C26 39, 32 37, 36 39 C33 45, 29 48, 22 49 Z" fill="#dc2626" />
        <circle cx="38" cy="24" r="6" fill="#166534" />
        <circle cx="40" cy="23" r="1.4" fill="#fef08a" />
        <polygon points="44,23 50,25 44,27" fill="#d97706" />
        <path d="M20 59 L14 67 M24 58 L20 68 M28 57 L29 66" stroke="#dc2626" strokeWidth="2.2" strokeLinecap="round" />
      </g>
    );
  }

  const G = '#15803d';
  const R = '#dc2626';
  const B = '#1d4ed8';

  const coords: Record<number, [number, number, number, string][]> = {
    2: [
      [30, 16, 22, G],
      [30, 44, 22, G],
    ],
    3: [
      [30, 16, 22, G],
      [20, 44, 22, G],
      [40, 44, 22, G],
    ],
    4: [
      [20, 16, 22, G],
      [40, 16, 22, G],
      [20, 44, 22, G],
      [40, 44, 22, G],
    ],
    5: [
      [18, 15, 22, G],
      [42, 15, 22, G],
      [30, 30, 22, R],
      [18, 45, 22, G],
      [42, 45, 22, G],
    ],
    6: [
      [18, 16, 22, G],
      [30, 16, 22, G],
      [42, 16, 22, G],
      [18, 44, 22, G],
      [30, 44, 22, G],
      [42, 44, 22, G],
    ],
    7: [
      [30, 11, 18, R],
      [18, 32, 18, G],
      [30, 32, 18, B],
      [42, 32, 18, G],
      [18, 53, 18, G],
      [30, 53, 18, B],
      [42, 53, 18, G],
    ],
    8: [
      [16, 13, 19, G],
      [44, 13, 19, G],
      [25, 20, 15, G],
      [35, 20, 15, G],
      [25, 45, 15, G],
      [35, 45, 15, G],
      [16, 48, 19, G],
      [44, 48, 19, G],
    ],
    9: [
      [18, 11, 18, R],
      [30, 11, 18, B],
      [42, 11, 18, G],
      [18, 32, 18, R],
      [30, 32, 18, B],
      [42, 32, 18, G],
      [18, 53, 18, R],
      [30, 53, 18, B],
      [42, 53, 18, G],
    ],
  };

  return (
    <g>
      {(coords[value] ?? []).map(([x, y, h, color], idx) => (
        <BambooStick key={idx} x={x} y={y} h={h} color={color} />
      ))}
    </g>
  );
}

function TileFaceSvg({ tile }: { tile: Tile }) {
  if (tile.material === 'wild') {
    return (
      <svg viewBox="0 0 60 80" className="tile-svg" aria-hidden="true">
        <defs>
          <linearGradient id="wildGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#a855f7" />
            <stop offset="50%" stopColor="#ec4899" />
            <stop offset="100%" stopColor="#f59e0b" />
          </linearGradient>
        </defs>
        <rect x="6" y="7" width="48" height="66" rx="8" fill="url(#wildGrad)" opacity="0.18" />
        <polygon
          points="30,10 34,21 46,21 36,28 40,39 30,32 20,39 24,28 14,21 26,21"
          fill="url(#wildGrad)"
        />
        <text
          x="30"
          y="63"
          textAnchor="middle"
          fontSize="26"
          fontWeight="900"
          fill="url(#wildGrad)"
          fontFamily="KaiTi, STKaiti, serif"
        >
          赖
        </text>
      </svg>
    );
  }

  if (tile.suit === 'm') {
    return (
      <svg viewBox="0 0 60 80" className="tile-svg" aria-hidden="true">
        <text
          x="30"
          y="33"
          textAnchor="middle"
          fontSize="25"
          fontWeight="900"
          fill={tile.material === 'red' ? '#dc2626' : '#1e293b'}
          fontFamily="KaiTi, STKaiti, 'Microsoft YaHei', serif"
        >
          {CN_NUM[tile.value]}
        </text>
        <text
          x="30"
          y="65"
          textAnchor="middle"
          fontSize="30"
          fontWeight="900"
          fill="#c81e1e"
          fontFamily="KaiTi, STKaiti, 'Microsoft YaHei', serif"
        >
          萬
        </text>
      </svg>
    );
  }

  if (tile.suit === 'p') {
    return (
      <svg viewBox="0 0 60 80" className="tile-svg" aria-hidden="true">
        {renderPinPips(tile.value)}
      </svg>
    );
  }

  if (tile.suit === 's') {
    return (
      <svg viewBox="0 0 60 80" className="tile-svg" aria-hidden="true">
        {renderBamboo(tile.value)}
      </svg>
    );
  }

  // 字牌
  if (tile.value === 7) {
    return (
      <svg viewBox="0 0 60 80" className="tile-svg" aria-hidden="true">
        <rect x="11" y="13" width="38" height="54" rx="5" fill="none" stroke="#1d4ed8" strokeWidth="3.2" />
        <rect x="16" y="18" width="28" height="44" rx="3" fill="none" stroke="#1d4ed8" strokeWidth="1.4" strokeDasharray="4 2" />
      </svg>
    );
  }

  const honorColor = tile.value === 5 ? '#dc2626' : tile.value === 6 ? '#15803d' : '#1e293b';
  return (
    <svg viewBox="0 0 60 80" className="tile-svg" aria-hidden="true">
      <text
        x="30"
        y="53"
        textAnchor="middle"
        fontSize="36"
        fontWeight="900"
        fill={honorColor}
        fontFamily="KaiTi, STKaiti, 'Microsoft YaHei', serif"
      >
        {HONOR_TEXT[tile.value]}
      </text>
    </svg>
  );
}

export const MahjongTile: React.FC<MahjongTileProps> = ({
  tile,
  size = 'md',
  faceDown = false,
  selected = false,
  active = false,
  recommended = false,
  isLatestDiscard = false,
  isDrawn = false,
  shattered = false,
  disabled = false,
  badgeText,
  activePopText,
  popTone = 'chips',
  onClick,
  onMouseEnter,
  onMouseLeave,
  onContextMenu,
  onToggleLock,
  titleOverride,
}) => {
  if (faceDown) {
    return (
      <div className={`mj-tile mj-size-${size} mj-facedown`} aria-hidden="true">
        <div className="mj-back-pattern" />
      </div>
    );
  }

  const meta = MATERIAL_META[tile.material];
  const label = tileLabel(tile);
  const isSpecial = tile.material !== 'normal';
  const showRichTileCard = isSpecial && size !== 'xs';
  const matTokens = showRichTileCard ? tokenizeSemanticText(meta.desc) : [];

  const classes = [
    'mj-tile',
    `mj-size-${size}`,
    `mj-mat-${tile.material}`,
    selected ? 'mj-selected' : '',
    active ? 'mj-active' : '',
    recommended ? 'mj-recommended' : '',
    isLatestDiscard ? 'mj-latest-discard' : '',
    isDrawn ? 'mj-drawn' : '',
    shattered ? 'mj-shattered' : '',
    disabled ? 'mj-disabled' : '',
    onClick && !disabled ? 'mj-clickable' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={classes}
      onClick={disabled ? undefined : onClick}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      onContextMenu={onContextMenu}
      title={showRichTileCard ? undefined : titleOverride ?? `${label}（+${tileBaseChips(tile)} 底分）`}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick && !disabled ? 0 : undefined}
      onKeyDown={(e) => {
        if (!disabled && onClick && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          onClick();
        }
      }}
    >
      <div className="mj-tile-face">
        <TileFaceSvg tile={tile} />
      </div>

      {showRichTileCard && (
        <div className={`rich-hover-card tile-hover-card mat-${tile.material}`} role="tooltip">
          <div className="rhc-head">
            <span className={`mj-mat-badge static mj-mat-badge-${tile.material}`}>{meta.shortTag}</span>
            <strong>{meta.name}</strong>
            <span className="rhc-sub">{label}</span>
          </div>
          <p className="rhc-desc">
            {matTokens.map((tk, i) =>
              tk.tone ? (
                <span key={i} className={`sem-tok is-${tk.tone}`}>
                  {tk.text}
                </span>
              ) : (
                <React.Fragment key={i}>{tk.text}</React.Fragment>
              )
            )}
          </p>
        </div>
      )}

      {active && activePopText && (
        <span className={`mj-pop-bubble tone-${popTone}`}>{activePopText}</span>
      )}

      {shattered && <span className="mj-shatter-cracks" aria-hidden="true" />}

      {meta.shortTag && size !== 'xs' && (
        <span className={`mj-mat-badge mj-mat-badge-${tile.material}`}>{meta.shortTag}</span>
      )}
      {meta.shortTag && size === 'xs' && (
        <span className={`mj-mat-dot mj-mat-badge-${tile.material}`} />
      )}

      {recommended && !selected && size !== 'xs' && (
        <span className="mj-rec-badge">{badgeText ?? '听'}</span>
      )}

      {onToggleLock && (
        <button
          type="button"
          className={`mj-lock-btn ${tile.locked ? 'is-locked' : ''}`}
          title={tile.locked ? '点击解锁' : '锁住此牌'}
          onClick={(e) => {
            e.stopPropagation();
            onToggleLock();
          }}
        >
          <Lock size={11} />
        </button>
      )}
    </div>
  );
};
