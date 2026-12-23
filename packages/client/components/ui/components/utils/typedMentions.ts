import type { Channel, Client, User } from "stoat.js";

type Person = Pick<User, "id" | "username" | "discriminator">;

/** Code and links: an "@name" in here is not a mention */
const RE_skip = /(```[\s\S]*?(?:```|$)|`[^`\n]*`|https?:\/\/\S+)/;

/** "@username" or "@username#1234", not part of an email, path or mention */
const RE_typedMention =
  /(?<![\p{L}\p{N}_.\-/\\<@[])@([\p{L}\p{N}_.-]+)(?:#(\d{4})(?!\d))?/gu;

/**
 * Turn "@username" written out in full into a real mention.
 *
 * Only exact usernames of `people` count. A name that nobody or more than one
 * person has is left alone, and so are @everyone and @online.
 */
export function replaceTypedMentions(content: string, people: Person[]) {
  const find = (name: string, discriminator?: string) => {
    const wanted = name.toLowerCase();
    if (wanted === "everyone" || wanted === "online") return;

    const matches = people.filter(
      (person) =>
        person.username?.toLowerCase() === wanted &&
        (!discriminator || person.discriminator === discriminator),
    );

    return matches.length === 1 ? matches[0] : undefined;
  };

  return content
    .split(RE_skip)
    .map((part, index) =>
      index % 2
        ? part
        : part.replace(
            RE_typedMention,
            (text, name: string, discriminator?: string) => {
              const person = find(name, discriminator);
              if (person) return `<@${person.id}>`;
              if (discriminator) return text;

              // "thanks @name." - the full stop is not part of the name
              const trimmed = name.replace(/[.-]+$/, "");
              const trimmedPerson =
                trimmed !== name ? find(trimmed) : undefined;
              return trimmedPerson
                ? `<@${trimmedPerson.id}>${name.slice(trimmed.length)}`
                : text;
            },
          ),
    )
    .join("");
}

/**
 * Same, for a message about to be sent to (or edited in) a channel
 */
export function resolveTypedMentions(
  client: Client,
  channel: Channel | undefined,
  content: string,
) {
  if (!channel || !content.includes("@")) return content;

  const serverId = channel.serverId;
  const people = serverId
    ? client.serverMembers
        .filter((member) => member.id.server === serverId)
        .map((member) => member.user)
    : channel.type === "Group" || channel.type === "DirectMessage"
      ? channel.recipients
      : [];

  const resolved = replaceTypedMentions(
    content,
    people.filter((person) => !!person) as User[],
  );

  // A mention can be longer than the name; never push a message over the limit
  const limit = client.configured()
    ? (client.configuration?.features.limits.default.message_length ?? 2000)
    : 2000;
  return resolved.length > limit ? content : resolved;
}
