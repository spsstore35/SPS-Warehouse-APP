import React from 'react';
import { CheckCircle, Eye, X } from 'lucide-react';
import type { AuditLogEntry } from '../types/inventory';

interface Props {
  message: string;
  log?: AuditLogEntry;
  /** Tap on the card (only when it carries an activity log to open). */
  onOpen?: () => void;
  onDismiss: () => void;
}

/** The confirmation toast. Lives inside BottomStack so it can never cover another bottom item. */
export const ToastCard: React.FC<Props> = ({ message, log, onOpen, onDismiss }) => (
  <div
    onClick={() => {
      if (log && onOpen) onOpen();
    }}
    className={`pointer-events-auto p-3 sm:p-3.5 rounded-2xl bg-white border border-slate-200 shadow-2xl text-xs text-slate-900 flex items-center justify-between gap-3 animate-in fade-in slide-in-from-bottom-3 duration-200 transition-all ${
      log ? 'cursor-pointer hover:border-amber-400 hover:shadow-amber-500/10' : ''
    }`}
    title={log ? 'Click to view detailed breakdown' : undefined}
  >
    {log?.productImage && (
      <div className="w-11 h-11 rounded-xl overflow-hidden bg-slate-100 border border-slate-200 shrink-0 shadow-xs">
        <img src={log.productImage} alt="" className="w-full h-full object-cover" />
      </div>
    )}
    <div className="flex-1 min-w-0">
      <div className="flex items-center gap-1.5 font-bold text-slate-900">
        <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
        <span className="line-clamp-2 break-words">{message}</span>
      </div>
      {log && (
        <div className="text-[11px] text-amber-800 font-bold mt-0.5 flex items-center gap-1">
          <Eye className="w-3 h-3 text-amber-600" />
          <span>Tap to view detailed breakdown</span>
          <span aria-hidden="true">→</span>
        </div>
      )}
    </div>
    <button
      onClick={(e) => {
        e.stopPropagation();
        onDismiss();
      }}
      className="text-slate-400 hover:text-slate-700 p-1 shrink-0"
      title="Dismiss"
    >
      <X className="w-3.5 h-3.5" />
    </button>
  </div>
);
