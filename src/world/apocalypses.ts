/** M4: the catalogue of personalized doom. All of it harmless. */
export const APOCALYPSES = [
  { name: "The Left Sock Event", detail: "Every sock you own is now a left sock." },
  { name: "Eternal Buffering", detail: "Every video you watch will buffer at 99% forever." },
  { name: "The Lukewarm Age", detail: "Your coffee will be exactly room temperature for the rest of time." },
  { name: "Reply-All Purgatory", detail: "You have been added to a 4,000-person email thread about parking." },
  { name: "The Great Unsubscribe", detail: "Every newsletter you ever unsubscribed from is back. In triplicate." },
  { name: "Tangled Cable Rapture", detail: "Every charger you own is now permanently knotted." },
  { name: "The Damp Sock Prophecy", detail: "You will step in a small puddle wearing socks. Daily." },
  { name: "Autocorrect Ascension", detail: "Autocorrect now changes every 'ok' to 'okra'." },
] as const;

export type Apocalypse = (typeof APOCALYPSES)[number];
