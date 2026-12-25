/** The time of day in a time zone, such as 14:05. */
export function formatTime(date: Date, timeZone?: string, hasSeconds = false): string {
  const options: Intl.DateTimeFormatOptions = {
    hour: "2-digit",
    minute: "2-digit",
    ...(hasSeconds && { second: "2-digit" }),
    hourCycle: "h23",
  };
  try {
    return new Intl.DateTimeFormat("en", { ...options, ...(timeZone && { timeZone }) }).format(
      date,
    );
  } catch {
    // An old browser may not know the zone. Its own is most likely right.
    return new Intl.DateTimeFormat("en", options).format(date);
  }
}
