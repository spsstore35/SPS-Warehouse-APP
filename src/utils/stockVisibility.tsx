import React, { createContext, useContext } from 'react';

/**
 * Stock numbers (how many pieces are in the warehouse) are visible to the full admin and every
 * team member. Leaders and workers without a team never get them (the database enforces it; the
 * app uses this flag to hide boxes that would otherwise show empty or zero numbers).
 * Sending a "Request Count Adjustment" is narrower: only full admin, Inventory, Marketing, Troops.
 */
const StockVisibilityContext = createContext<boolean>(true);
const StockRequestContext = createContext<boolean>(true);

export const StockVisibilityProvider: React.FC<{ canSee: boolean; canRequest?: boolean; children: React.ReactNode }> = ({ canSee, canRequest = true, children }) => (
  <StockVisibilityContext.Provider value={canSee}>
    <StockRequestContext.Provider value={canRequest}>{children}</StockRequestContext.Provider>
  </StockVisibilityContext.Provider>
);

export function useCanSeeStock(): boolean {
  return useContext(StockVisibilityContext);
}

export function useCanRequestStockAdjustment(): boolean {
  return useContext(StockRequestContext);
}
