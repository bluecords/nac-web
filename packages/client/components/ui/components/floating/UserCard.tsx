import { JSX } from "solid-js";

import { useQuery } from "@tanstack/solid-query";
import { cva } from "styled-system/css";
import { styled } from "styled-system/jsx";

import { useClient, useServerMember } from "@revolt/client";
import { useModals } from "@revolt/modal";
import { useSmartParams } from "@revolt/routing";

import { Profile } from "../features";

/**
 * Base element for the card
 */
const base = cva({
  base: {
    // padding: "var(--gap-md)",

    color: "var(--md-sys-color-on-surface)",
    background: "var(--md-sys-color-surface-container-high)",
    boxShadow: "0 0 3px var(--md-sys-color-shadow)",

    // Never wider than a phone screen less a small margin: at 340px the card
    // ran off a 375px screen and its "..." button could not be reached.
    width: "min(340px, calc(100vw - 16px))",
    height: "400px",

    borderRadius: "var(--borderRadius-xl)",
  },
});

/**
 * User Card
 */
export function UserCard(
  props: JSX.Directives["floating"]["userCard"] &
    object & { onClose: () => void },
) {
  const { openModal } = useModals();
  const client = useClient();
  const params = useSmartParams();

  // Same member on every device: fetch it if this one has not cached it.
  const { member } = useServerMember(
    client,
    () => props.user.id,
    () => props.member?.server?.id ?? params().serverId,
    () => props.member,
  );

  const query = useQuery(() => ({
    queryKey: ["profile", props.user.id],
    queryFn: () => props.user.fetchProfile(),
  }));

  function openFull() {
    openModal({ type: "user_profile", user: props.user });
    props.onClose();
  }

  return (
    <div
      use:invisibleScrollable={{ class: base() }}
      on:pointerdown={(e) => {
        // Keep the card from dismissing when clicking inside it - but not at
        // the cost of interactive elements (Add Friend, block, etc.). Those
        // rely on this same pointerdown to drive their own press state
        // (solid-aria's createButton), and stopping it here meant the click
        // landed, looked normal, and did nothing - no request ever left the
        // browser. Only intercept clicks that aren't on a button.
        if (!(e.target as HTMLElement).closest("button")) {
          e.preventDefault();
          e.stopImmediatePropagation();
        }
      }}
    >
      <Grid>
        <Profile.Banner
          width={2}
          user={props.user}
          member={member()}
          bannerUrl={query.data?.animatedBannerURL}
          onClick={openFull}
        />

        <Profile.Actions
          user={props.user}
          member={member()}
          width={2}
          onClose={props.onClose}
        />
        <Profile.Roles member={member()} />
        <Profile.Badges user={props.user} />
        <Profile.Status user={props.user} />
        <Profile.Joined user={props.user} member={member()} />
        <Profile.Bio content={query.data?.content} onClick={openFull} />
      </Grid>
    </div>
  );
}

const Grid = styled("div", {
  base: {
    display: "grid",
    gap: "var(--gap-md)",
    padding: "var(--gap-md)",
    gridTemplateColumns: "repeat(2, 1fr)",
  },
});
