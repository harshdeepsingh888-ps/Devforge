import { createContext, useContext } from "react";

const AccountSettingsContext = createContext<(() => void) | null>(null);

export const AccountSettingsProvider = AccountSettingsContext.Provider;

/** Opens the account settings from anywhere inside the app's frame. */
export function useOpenAccountSettings(): () => void {
  const open = useContext(AccountSettingsContext);
  if (!open) throw new Error("useOpenAccountSettings needs an AccountSettingsProvider above it.");
  return open;
}
