import React from 'react';
import { BellOff, X } from 'lucide-react';
import type { CoachTip } from '../utils/onboarding';
import { tokenizeSemanticText } from '../utils/onboarding';

interface CoachToastProps {
  tip: CoachTip;
  onDismiss: () => void;
  onMuteAll: () => void;
}

export const CoachToast: React.FC<CoachToastProps> = ({ tip, onDismiss, onMuteAll }) => {
  const tokens = tokenizeSemanticText(tip.body);
  return (
    <aside
      className={`coach-toast accent-${tip.accent ?? 'gold'}`}
      role="status"
      aria-live="polite"
    >
      <div className="coach-avatar" aria-hidden="true">
        🤡
      </div>
      <div className="coach-body">
        <div className="coach-head">
          <strong>{tip.title}</strong>
          <div className="coach-actions">
            <button
              type="button"
              className="coach-mute-btn"
              onClick={onMuteAll}
              title="不再显示新手微提示（可在「指南」中重新开启）"
            >
              <BellOff size={11} /> 不再提示
            </button>
            <button
              type="button"
              className="coach-close-btn"
              onClick={onDismiss}
              aria-label="知道了"
            >
              <X size={13} />
            </button>
          </div>
        </div>
        <p className="coach-text">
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
      </div>
    </aside>
  );
};
