import React, { createContext, useContext } from 'react';

/**
 * Stock numbers (how many pieces are in the warehouse) are only visible to the full admin and the
 * Inventory and Marketing teams. The database enforces it; the app uses this flag to hide the
 * boxes that would otherwise show empty or zero numbers.
 */
const StockVisibilityContext = createContext<boolean>(true);

export const StockVisibilityProvider: React.FC<{ canSee: boolean; children: React.ReactNode }> = ({ canSee, children }) => (
  <StockVisibilityContext.Provider value={canSee}>{children}</StockVisibilityContext.Provider>
);

export function useCanSeeStock(): boolean {
  return useContext(StockVisibilityContext);
}
