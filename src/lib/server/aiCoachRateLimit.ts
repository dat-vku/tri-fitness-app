type RateWindow = {
  count: number;
  resetAt: number;
};

const liveWindows = new Map<string, RateWindow>();
const managementWindows = new Map<string, RateWindow>();

function isLimited(
  windows: Map<string, RateWindow>,
  key: string,
  limit: number,
  windowMs: number
) {
  const now = Date.now();
  const window = windows.get(key);

  if (!window || now >= window.resetAt) {
    windows.set(key, { count: 1, resetAt: now + windowMs });
    return false;
  }

  if (window.count >= limit) return true;
  window.count += 1;

  if (windows.size > 10_000) {
    for (const [windowKey, windowValue] of windows) {
      if (windowValue.resetAt <= now) windows.delete(windowKey);
    }
  }

  return false;
}

export function isLiveFeedbackRateLimited(userId: string) {
  return isLimited(liveWindows, userId, 12, 60_000);
}

export function isCoachManagementRateLimited(userId: string) {
  return isLimited(managementWindows, userId, 6, 60_000);
}
