/**
 * This device's emoji usage ("Most used" in the picker, quick reactions in the
 * phone long-press menu).
 *
 * A LEAF module on purpose: the message menu (components/app) imports it, and
 * importing the picker itself from there created an import cycle that crashed
 * NAC on load ("Cannot access 'cn' before initialization", 2026-12-10). Keep
 * design/ui imports out of this file.
 */
import { createMemo, createSignal } from "solid-js";

import type { Emoji } from "stoat.js";

import { useClient } from "@revolt/client";
import { useState } from "@revolt/state";

import emojiMapping from "../../../../../emojiMapping.json";

const USAGE_KEY = "nac:emoji-usage";

/**
 * How often this device has picked each emoji. Kept in this browser only: it
 * is a convenience, and a failed read or write must never break the picker.
 */
function readUsage(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(USAGE_KEY) ?? "{}") ?? {};
  } catch {
    return {};
  }
}

export const [usage, setUsage] =
  createSignal<Record<string, number>>(readUsage());

export function recordUsage(key: string) {
  const next = { ...readUsage() };
  next[key] = (next[key] ?? 0) + 1;
  setUsage(next);
  try {
    localStorage.setItem(USAGE_KEY, JSON.stringify(next));
  } catch {
    /* not saved; still counted for this session */
  }
}

/**
 * Quick reactions for the phone long-press menu (Discord-style row on top of
 * the menu): this device's most-used emoji, topped up with common defaults.
 * Must be called inside a component (reads the client and server list).
 */
const QUICK_DEFAULTS = [
  "thumbs-up",
  "red-heart",
  "joy",
  "mouth-open",
  "cry",
  "folded-hands",
];

export type QuickReaction =
  | { key: string; reaction: string; text: string; emoji?: undefined }
  | { key: string; reaction: string; emoji: Emoji; text?: undefined };

export function useQuickReactions(count: number) {
  const client = useClient();
  const state = useState();
  const mapping = emojiMapping as Record<string, string>;

  return createMemo(() => {
    const out: QuickReaction[] = [];
    const keys = [
      ...Object.entries(usage())
        .sort((a, b) => b[1] - a[1])
        .map(([key]) => key),
      ...QUICK_DEFAULTS.map((name) => `u:${name}`),
    ];

    for (const key of keys) {
      if (out.length >= count) break;
      if (out.some((entry) => entry.key === key)) continue;

      if (key.startsWith("u:")) {
        const text = mapping[key.slice(2)];
        if (text) out.push({ key, reaction: text, text });
        continue;
      }

      const id = key.slice(2);
      for (const server of state.ordering.orderedServers(client())) {
        const emoji = server.emojis.find((e) => e.id === id);
        if (emoji) {
          out.push({ key, reaction: emoji.id, emoji });
          break;
        }
      }
    }

    return out;
  });
}

export { recordUsage as recordEmojiUsage };
