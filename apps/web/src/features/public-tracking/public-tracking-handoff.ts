import { validateLookup, type LookupPair } from './lookup-input';

let pending: LookupPair | null = null;
let bound = false;

function bindPageHide() {
  if (bound || typeof window === 'undefined') return;
  bound = true;
  window.addEventListener('pagehide', () => {
    pending = null;
  });
}

/** Stores a validated lookup pair only in module memory for a single SPA navigation handoff. */
export function setPublicTrackingHandoff(orderCode: string, phoneLast4: string): LookupPair | null {
  const result = validateLookup(orderCode, phoneLast4);
  if (!result.ok) {
    pending = null;
    return null;
  }
  bindPageHide();
  pending = result.pair;
  return pending;
}

/** Consumes and immediately clears the pending lookup pair from memory. */
export function consumePublicTrackingHandoff(): LookupPair | null {
  const pair = pending;
  pending = null;
  return pair;
}

/** Explicitly clears any unconsumed lookup handoff from memory. */
export function clearPublicTrackingHandoff(): void {
  pending = null;
}
