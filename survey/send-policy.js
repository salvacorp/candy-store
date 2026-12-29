// Match the WAF's 10-second mitigation window. A 429 pauses further network
// sends while leaving the survey's queue intact, including offline catch-up.
const RATE_LIMIT_COOLDOWN_MS = 10000;

export function createSendPolicy(now = () => Date.now()) {
  let limitedUntil = 0;
  return {
    canSend() {
      return now() >= limitedUntil;
    },
    classify(response) {
      if (response.status === 429) {
        const header = response.headers.get("Retry-After");
        const seconds = header === null ? NaN : Number(header);
        const date = header === null ? NaN : Date.parse(header);
        const delay = Number.isFinite(seconds) ? seconds * 1000 : date - now();
        limitedUntil = now() + Math.max(
          RATE_LIMIT_COOLDOWN_MS,
          Number.isFinite(delay) ? delay : 0
        );
        return "limited";
      }
      if (response.status === 204) return "saved";
      // The survey this page shows no longer takes answers (ATS-162).
      if (response.status === 409) return "outdated";
      if (response.status === 408 || response.status >= 500) return "retry";
      if (response.status >= 400) return "rejected";
      return "retry"; // any other 2xx/3xx is not a confirmed save
    },
  };
}
