import { Show, createMemo, createSignal } from "solid-js";

import { styled } from "styled-system/jsx";

import { useClient } from "@revolt/client";
import { useNavigate } from "@revolt/routing";
import { Button, Text } from "@revolt/ui";

/**
 * "X sent you a friend request" banner (phone layout).
 *
 * WHY: measured 2026-12-01, only 29 of 96 members had push turned on on any
 * device, and 5 of the 6 people NkdFarmboy had sent requests to had none - so
 * a request raised no alert at all. The only sign was a small count on the
 * friends icon INSIDE the side menu. Bunjie approved the sketch 2026-12-01
 * ("Yes, build it"): a banner above the chat with Accept / View / close.
 *
 * Closing it hides the requests that are pending right now; a NEW request
 * brings it back. Remembered per device.
 */

const DISMISSED_KEY = "nac:fr-banner-dismissed";

function readDismissed(): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(DISMISSED_KEY) ?? "[]");
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

export function FriendRequestBanner() {
  const client = useClient();
  const navigate = useNavigate();

  const [dismissed, setDismissed] = createSignal<string[]>(readDismissed());
  const [busy, setBusy] = createSignal(false);

  const incoming = createMemo(
    () =>
      client()?.users.filter((user) => user.relationship === "Incoming") ?? [],
  );

  // Requests not yet closed on this device, newest first (ids are ULIDs).
  const unseen = createMemo(() =>
    incoming()
      .filter((user) => !dismissed().includes(user.id))
      .sort((a, b) => b.id.localeCompare(a.id)),
  );

  const first = () => unseen()[0];

  function close() {
    // Keep only ids still pending, so the stored list cannot grow forever.
    const ids = incoming().map((user) => user.id);
    try {
      localStorage.setItem(DISMISSED_KEY, JSON.stringify(ids));
    } catch {
      // Private mode: hide for this visit only.
    }
    setDismissed(ids);
  }

  async function accept() {
    const user = first();
    if (!user || busy()) return;
    setBusy(true);
    try {
      await user.addFriend();
    } catch {
      // Leave the banner up; "View" still works.
    } finally {
      setBusy(false);
    }
  }

  function view() {
    close();
    navigate("/friends?tab=pending");
  }

  return (
    <Show when={first()}>
      {(user) => (
        <Banner role="status">
          <Row>
            <Show when={user().avatarURL}>
              <Avatar src={user().avatarURL} alt="" />
            </Show>
            <Text size="small">
              <strong>{user().displayName ?? user().username}</strong> sent
              you a friend request
              <Show when={unseen().length > 1}>
                <br />
                and {unseen().length - 1} more
              </Show>
            </Text>
            <Close aria-label="Close" onClick={close}>
              <span>close</span>
            </Close>
          </Row>
          <Buttons>
            <Button size="sm" variant="text" onPress={view}>
              View
            </Button>
            <Button size="sm" variant="filled" onPress={accept}>
              Accept
            </Button>
          </Buttons>
        </Banner>
      )}
    </Show>
  );
}

// Below the channel header (the menu button is at top 8px, 40px tall) and
// under the side menu (z-index 400), so opening the menu covers it rather than
// the other way round. The "Notifications are off" banner sits at the bottom,
// so the two never overlap.
const Banner = styled("div", {
  base: {
    position: "fixed",
    left: "8px",
    right: "8px",
    top: "calc(60px + env(safe-area-inset-top, 0px))",
    zIndex: 340,
    borderRadius: "12px",
    boxShadow: "0 2px 12px #0006",
    display: "flex",
    flexDirection: "column",
    gap: "var(--gap-sm)",
    padding: "var(--gap-md)",
    color: "var(--md-sys-color-on-primary-container)",
    background: "var(--md-sys-color-primary-container)",
  },
});

const Row = styled("div", {
  base: {
    display: "flex",
    alignItems: "center",
    gap: "var(--gap-md)",
    "& > :nth-child(2)": { flex: 1 },
  },
});

const Avatar = styled("img", {
  base: {
    width: "32px",
    height: "32px",
    borderRadius: "50%",
    objectFit: "cover",
    flexShrink: 0,
  },
});

const Close = styled("button", {
  base: {
    background: "none",
    border: "none",
    cursor: "pointer",
    padding: "4px",
    color: "inherit",
    fontFamily: "Material Symbols Outlined",
    fontSize: "20px",
    flexShrink: 0,
  },
});

const Buttons = styled("div", {
  base: {
    display: "flex",
    justifyContent: "flex-end",
    gap: "var(--gap-sm)",
  },
});
