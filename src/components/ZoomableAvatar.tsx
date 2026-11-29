import React, { useState } from 'react';
import { createPortal } from 'react-dom';

/** Round/rounded avatar box. If the person has a photo, tapping it shows the photo big. */
export function ZoomableAvatar({
  url,
  name,
  className,
  style,
  fallback,
}: {
  url?: string;
  name: string;
  className: string;
  style?: React.CSSProperties;
  fallback: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  if (!url) {
    return (
      <span className={className} style={style}>
        {fallback}
      </span>
    );
  }
  return (
    <>
      <span
        role="button"
        tabIndex={0}
        title={`Show ${name}'s photo`}
        className={`${className} overflow-hidden cursor-zoom-in`}
        style={style}
        onClick={(e) => {
          e.stopPropagation();
          e.preventDefault();
          setMenu(true);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.stopPropagation();
            e.preventDefault();
            setMenu(true);
          }
        }}
      >
        <img src={url} alt="" className="w-full h-full object-cover" />
      </span>
      {menu &&
        createPortal(
          <div
            className="fixed inset-0 z-[290] bg-black/40 flex items-end sm:items-center justify-center p-4"
            onClick={(e) => {
              e.stopPropagation();
              setMenu(false);
            }}
          >
            <div className="w-full max-w-xs bg-white rounded-2xl shadow-2xl p-2 space-y-1" onClick={(e) => e.stopPropagation()}>
              <div className="px-3 pt-2 pb-1 text-xs font-bold text-slate-500 truncate">{name}</div>
              <button
                type="button"
                onClick={() => {
                  setMenu(false);
                  setOpen(true);
                }}
                className="w-full text-left px-3 py-2.5 rounded-xl text-sm font-bold text-slate-900 hover:bg-slate-100"
              >
                View image
              </button>
              <button
                type="button"
                onClick={() => setMenu(false)}
                className="w-full text-left px-3 py-2.5 rounded-xl text-sm font-semibold text-slate-500 hover:bg-slate-100"
              >
                Cancel
              </button>
            </div>
          </div>,
          document.body
        )}
      {open &&
        createPortal(
          <div
            className="fixed inset-0 z-[300] bg-black/80 flex flex-col items-center justify-center p-4 cursor-zoom-out"
            onClick={(e) => {
              e.stopPropagation();
              setOpen(false);
            }}
          >
            <img src={url} alt={name} className="max-w-full max-h-[80vh] rounded-2xl object-contain shadow-2xl" />
            <div className="mt-3 text-white font-bold text-sm">{name}</div>
            <div className="mt-1 text-white/70 text-xs">Tap anywhere to close</div>
          </div>,
          document.body
        )}
    </>
  );
}
