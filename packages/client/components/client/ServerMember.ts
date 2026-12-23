import {
  type Accessor,
  createComputed,
  createMemo,
  createSignal,
  on,
  onCleanup,
} from "solid-js";
import type { Client, ServerMember } from "stoat.js";

/**
 * Result of asking the server for a membership
 * - member: they are a member (now cached)
 * - not_member: the server answered NotFound
 * - error: anything else (offline, ratelimited, server error) - we do NOT know
 */
type FetchResult =
  | { kind: "member"; member: ServerMember }
  | { kind: "not_member" }
  | { kind: "error" };

/**
 * The system user id, which is never a member and never worth fetching
 */
export const SYSTEM_USER_ID = "00000000000000000000000000";

/**
 * Give up waiting after this long and show what the cache has
 */
const FETCH_TIMEOUT_MS = 8000;

/**
 * In-flight member fetches, shared so that a card and a menu opening for the
 * same person at once make one request, not two.
 */
const inflight = new Map<string, Promise<FetchResult>>();

/**
 * Whether an error thrown by the API client is a NotFound answer.
 * stoat-api throws the response body, as raw text or already parsed.
 */
export function isNotFound(error: unknown): boolean {
  let body = error;
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch {
      return false;
    }
  }
  return (body as { type?: unknown } | null)?.type === "NotFound";
}

/**
 * Fetch a server member if this client does not already hold a full copy.
 */
export function ensureServerMember(
  client: Client,
  serverId: string,
  userId: string,
): Promise<FetchResult> {
  const key = { server: serverId, user: userId };
  if (
    client.serverMembers.hasByKey(key) &&
    !client.serverMembers.isPartialByKey(key)
  ) {
    return Promise.resolve({
      kind: "member",
      member: client.serverMembers.getByKey(key)!,
    });
  }

  const id = serverId + userId;
  let pending = inflight.get(id);
  if (!pending) {
    pending = client.serverMembers
      .fetch(serverId, userId)
      .then((member): FetchResult => ({ kind: "member", member }))
      .catch(
        (error): FetchResult =>
          isNotFound(error) ? { kind: "not_member" } : { kind: "error" },
      )
      .finally(() => inflight.delete(id));
    inflight.set(id, pending);
  }

  return pending;
}

/**
 * Resolve a user's membership of a server for any screen that shows that
 * user's card or menu.
 *
 * The connection only ever delivers YOUR OWN memberships, so whether another
 * person's membership was cached used to depend on what this particular
 * device happened to have seen (they joined while you were online, you
 * scrolled past one of their messages, you opened the member list). Menus
 * built on that cache showed Edit roles / Timeout / Kick / Ban on one phone
 * and not on another for the same person. RULED BY BUNJIE 2026-12-01: every
 * phone shows the same thing, no hoops - so a screen that needs the member
 * fetches it itself.
 *
 * @param client Client accessor
 * @param userId The user being shown
 * @param serverId The server in scope (undefined outside a server)
 * @param hint A member the caller already has, used as-is when present
 */
export function useServerMember(
  client: Accessor<Client>,
  userId: Accessor<string | undefined>,
  serverId: Accessor<string | undefined>,
  hint?: Accessor<ServerMember | undefined>,
) {
  const [status, setStatus] = createSignal<
    "idle" | "loading" | "loaded" | "not_member" | "error"
  >("idle");

  const member = createMemo(() => {
    const given = hint?.();
    if (given) return given;

    const server = serverId();
    const user = userId();
    if (!server || !user) return undefined;

    return client().serverMembers.getByKey({ server, user });
  });

  // createComputed runs during setup, before the first render, so a menu
  // that has to fetch shows "Loading" from its very first paint instead of
  // briefly rendering without the staff items.
  createComputed(
    on([serverId, userId], ([server, user]) => {
      if (!server || !user || user === SYSTEM_USER_ID) {
        setStatus("idle");
        return;
      }

      const key = { server, user };
      const cache = client().serverMembers;
      if (hint?.() || (cache.hasByKey(key) && !cache.isPartialByKey(key))) {
        setStatus("loaded");
        return;
      }

      setStatus("loading");

      let settled = false;
      const timer = setTimeout(() => {
        // never leave someone staring at "Loading": show what we have
        if (!settled) setStatus("error");
      }, FETCH_TIMEOUT_MS);
      onCleanup(() => clearTimeout(timer));

      ensureServerMember(client(), server, user).then((result) => {
        settled = true;
        clearTimeout(timer);
        // ignore a reply for a person/server we have since moved away from
        if (serverId() !== server || userId() !== user) return;
        setStatus(
          result.kind === "member"
            ? "loaded"
            : result.kind === "not_member"
              ? "not_member"
              : "error",
        );
      });
    }),
  );

  return {
    member,
    /** Still asking the server whether this person is a member */
    loading: () => status() === "loading",
    /** The server answered that this person is not a member (never a guess) */
    notMember: () => status() === "not_member",
  };
}

/**
 * Whether we may edit this member's server identity (nickname/avatar).
 *
 * The ONE copy of this rule. The card's pencil button and the menu's
 * "Edit identity" each carried their own copy, and a phone-only member page
 * had a third set of staff rules - copies drift, and a person then looked
 * different depending on which screen you opened them from.
 */
export function canEditIdentity(
  member: ServerMember | undefined,
  user: { self: boolean },
): boolean {
  if (!member?.server) return false;
  const server = member.server;
  return user.self
    ? server.havePermission("ChangeNickname") ||
        server.havePermission("ChangeAvatar")
    : (server.havePermission("ManageNicknames") ||
        server.havePermission("RemoveAvatars")) &&
        !!server.member &&
        member.inferiorTo(server.member);
}
