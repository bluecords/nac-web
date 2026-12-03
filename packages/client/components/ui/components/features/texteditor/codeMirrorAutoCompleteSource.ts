import { Accessor, createMemo } from "solid-js";

import type {
  Completion,
  CompletionContext,
  CompletionResult,
} from "@codemirror/autocomplete";
import { Permission, User } from "stoat.js";

import { useClient } from "@revolt/client";
import {
  UNICODE_EMOJI_PACK_PUA,
  unicodeEmojiUrl,
} from "@revolt/markdown/emoji/UnicodeEmoji";
import { useState } from "@revolt/state";

import emojiMapping from "../../../emojiMapping.json";
import { AutoCompleteSearchSpace } from "../../utils/autoComplete";

import { isInCodeBlock } from "./codeMirrorCommon";

const EMOJI_KEYS = Object.keys(emojiMapping).sort();
const MAPPED_EMOJI_KEYS = EMOJI_KEYS.map(
  (id) =>
    ({
      type: "emoji",
      label: `:${id}:`,
      apply: emojiMapping[id as keyof typeof emojiMapping],
    }) as Completion,
);

// usernames may contain letters of any script, digits, "_", "." and "-"
const RE_match = /(?<!\w)(?:[:%#]\w*|@[\p{L}\p{N}_.-]*)/u;
const RE_emojiValidFor = /(?<!\w):\w*/;
const RE_roleValidFor = /(?<!\w)@\w*/;
const RE_channelValidFor = /(?<!\w)#\w*/;

/**
 * Keep the people and roles with a name that contains what was typed: names
 * starting with it first, then words starting with it, then the rest.
 *
 * Used instead of CodeMirror's own matching, which also accepts the typed
 * letters scattered across a name, so "see you @home" could tag a stranger.
 */
function filterMentions(
  options: (Completion & { names?: (string | undefined)[] })[],
  typed: string,
): Completion[] {
  const query = typed.toLowerCase();

  const rank = (option: (typeof options)[number]) =>
    Math.min(
      ...(option.names ?? [option.label.slice(1)]).map((raw) => {
        const name = raw?.normalize("NFKC").toLowerCase() ?? "";
        const at = name.indexOf(query);
        if (at < 0 || !name) return Infinity;
        if (at === 0) return 0;
        return name.split(/[^\p{L}\p{N}]+/u).some((w) => w.startsWith(query))
          ? 1
          : 2;
      }),
    );

  return options
    .map((option) => ({ option, rank: rank(option) }))
    .filter((entry) => entry.rank !== Infinity)
    .sort(
      (a, b) => a.rank - b.rank || a.option.label.localeCompare(b.option.label),
    )
    .map((entry) => entry.option);
}

export function codeMirrorAutoCompleteSource(
  searchSpace: Accessor<AutoCompleteSearchSpace>,
) {
  const state = useState();
  const client = useClient();

  const emoji = createMemo(() => {
    return ([] as Completion[]).concat(
      MAPPED_EMOJI_KEYS.map((emoji) => ({
        ...emoji,
        apply: `${UNICODE_EMOJI_PACK_PUA[state.settings.getValue("appearance:unicode_emoji")!] ?? ""}${emoji.apply as string}`,
        url: unicodeEmojiUrl(
          state.settings.getValue("appearance:unicode_emoji"),
          emoji.apply as string,
        ),
      })),
      client().emojis.map((emoji) => ({
        type: "emoji",
        label: `:${emoji.name}:`,
        apply: `:${emoji.id}: `,
        url: emoji.url,
      })),
    );
  });

  const everyone = createMemo(() =>
    searchSpace()?.canMentionEveryone
      ? ["everyone", "online"].map(
          (name) =>
            ({
              type: "user",
              label: `@${name}`,
              displayLabel: `@${name}`,
              detail:
                name === "everyone"
                  ? "All in this channel"
                  : "Online in channel",
              apply: `@${name} `,
            }) as Completion,
        )
      : [],
  );

  // Staff roles (any role that can moderate) are offered under "@" so any
  // member can reach the admins and mods; other roles stay behind "%".
  const staffRoles = createMemo(() =>
    searchSpace()?.canMentionRoles
      ? (searchSpace()?.roles ?? [])
          .filter(
            (role) =>
              (role.permissions.a &
                (Permission.TimeoutMembers | Permission.ManageMessages)) !==
              0n,
          )
          .sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0))
          .map(
            (role) =>
              ({
                type: "role",
                label: ("@" + role.name).normalize("NFKC"),
                displayLabel: "@" + role.name,
                detail: "Staff",
                apply: `<%${role.id}> `,
                colour: role.colour,
              }) as Completion,
          )
      : [],
  );

  const users = createMemo(() =>
    (
      searchSpace()?.members ??
      searchSpace()?.users ??
      client().users.toList()
    ).map((entry) => {
      // avoiding using `instanceof`, presumed slow
      const user = ((entry as { user: User })?.user ?? entry) as User;

      return {
        type: "user",
        label: ("@" + entry.displayName).normalize("NFKC"),
        // people are known by a server nickname, display name and username
        names: [
          entry.displayName,
          user.displayName,
          user.username,
          // a space ends the search, so let "@janedoe" find "Jane Doe"
          entry.displayName?.replace(/\s+/g, ""),
        ],
        displayLabel: entry.displayName,
        detail:
          entry.displayName !== user.username
            ? `${user.username}#${user.discriminator}`
            : undefined,
        apply: `<@${typeof entry.id === "string" ? entry.id : entry.id.user}> `,
        url: entry.animatedAvatarURL,
      };
    }),
  );

  const roles = createMemo(() => {
    return (
      searchSpace()?.roles?.map(
        (entry) =>
          ({
            type: "role",
            label: ("%" + entry.name).normalize("NFKC"),
            displayLabel: entry.name,
            apply: `<%${entry.id}> `,
            colour: entry.colour,
          }) as Completion,
      ) ?? []
    );
  });

  const channels = createMemo(() =>
    (searchSpace()?.channels ?? client().channels.toList()).map(
      (entry) =>
        ({
          type: "channel",
          label: ("#" + entry.name).normalize("NFKC"),
          displayLabel: "#" + entry.name,
          apply: `<#${entry.id}> `,
        }) as Completion,
    ),
  );

  // eslint-disable-next-line solid/reactivity
  return (context: CompletionContext) => {
    if (isInCodeBlock(context.state, context.pos, context.pos)) {
      return null;
    }

    const token = context.matchBefore(RE_match);
    if (!token) return null;
    const normalizedText = token.text.normalize("NFKC");
    switch (normalizedText[0]) {
      case ":":
        return {
          from: token.from,
          options: emoji(),
          validFor: RE_emojiValidFor,
        } as CompletionResult;
      case "@":
        return {
          from: token.from,
          options: filterMentions(
            [...everyone(), ...staffRoles(), ...users()],
            normalizedText.slice(1),
          ),
          filter: false,
        } as CompletionResult;
      case "%":
        return {
          from: token.from,
          options: roles(),
          validFor: RE_roleValidFor,
        } as CompletionResult;
      case "#":
        return {
          from: token.from,
          options: channels(),
          validFor: RE_channelValidFor,
        } as CompletionResult;
      default:
        return null;
    }
  };
}
