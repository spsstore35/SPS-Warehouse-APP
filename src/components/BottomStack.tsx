import React from 'react';

/**
 * One place for everything that sits at the bottom of the app: the confirmation toast, the
 * Face ID offer, and anything added later. Children stack upwards in order, so two of them can
 * never land on top of each other, and each keeps its own taps. The container itself lets taps
 * through to the page underneath.
 */
export const BottomStack: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="fixed inset-x-0 bottom-0 z-50 px-4 pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:pb-6 pointer-events-none print:hidden">
    <div className="mx-auto flex w-full max-w-md flex-col gap-2 md:ms-auto md:me-0">{children}</div>
  </div>
);
