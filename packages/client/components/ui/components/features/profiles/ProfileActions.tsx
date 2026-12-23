import { Show } from "solid-js";

import { useNavigate } from "@solidjs/router";
import { ServerMember, User } from "stoat.js";
import { styled } from "styled-system/jsx";

import { UserContextMenu } from "@revolt/app";
import {
  canEditIdentity,
  isIgnored,
  removeIgnored,
  useClient,
} from "@revolt/client";
import { useModals } from "@revolt/modal";
import { useSmartParams } from "@revolt/routing";

import MdCancel from "@material-design-icons/svg/filled/cancel.svg?component-solid";
import MdEdit from "@material-design-icons/svg/filled/edit.svg?component-solid";
import MdMoreVert from "@material-design-icons/svg/filled/more_vert.svg?component-solid";

import { Button, IconButton } from "../../design";
import { iconSize } from "../../utils";

/**
 * Actions shown on profile cards
 */
export function ProfileActions(props: {
  width: 2 | 3;

  user: User;
  member?: ServerMember;

  /**
   * Close whatever is showing these actions (e.g. the floating card), so it
   * does not stay open over the DM that Message navigates to
   */
  onClose?: () => void;
}) {
  const navigate = useNavigate();
  const { openModal, showError } = useModals();
  const client = useClient();
  const params = useSmartParams();

  // The channel in view, so the card's "..." carries the same
  // channel items (Mention, group options) that holding a name used to.
  const channel = () => {
    const id = params().channelId;
    return id ? client().channels.get(id) : undefined;
  };

  /**
   * Open direct message channel
   */
  function openDm() {
    props.user
      .openDM()
      .then((channel) => {
        navigate(`/channel/${channel.id}`);
        props.onClose?.();
      })
      .catch(showError);
  }

  /**
   * Send or accept a friend request
   */
  function addFriend() {
    props.user.addFriend().catch(showError);
  }

  /**
   * Cancel a request or remove a friend
   */
  function removeFriend() {
    props.user.removeFriend().catch(showError);
  }

  /**
   * Open edit menu
   */
  function openEdit() {
    openModal(
      props.member
        ? { type: "server_identity", member: props.member }
        : { type: "settings", config: "user" },
    );
  }

  /**
   * Unblock - also in the "..." menu, but a blocked or ignored member's way
   * back should not depend on finding that menu
   */
  function unblock() {
    props.user.unblockUser().catch(showError);
  }

  return (
    <Actions width={props.width}>
      <Show when={props.user.relationship === "Blocked"}>
        <Button onPress={unblock}>Unblock</Button>
      </Show>
      <Show when={!props.user.self && isIgnored(props.user.id)}>
        <Button onPress={() => removeIgnored(props.user.id)}>
          Stop ignoring
        </Button>
      </Show>
      <Show when={props.user.relationship === "None" && !props.user.bot}>
        <Button onPress={addFriend}>Add Friend</Button>
      </Show>
      <Show when={props.user.relationship === "Incoming"}>
        <Button onPress={addFriend}>Accept friend request</Button>
        <IconButton onPress={removeFriend}>
          <MdCancel />
        </IconButton>
      </Show>
      <Show when={props.user.relationship === "Outgoing"}>
        <Button onPress={removeFriend}>Cancel friend request</Button>
      </Show>
      <Show when={props.user.relationship === "Friend"}>
        <Button onPress={openDm}>Message</Button>
      </Show>

      <Show
        when={
          props.member
            ? canEditIdentity(props.member, props.user)
            : props.user.self
        }
      >
        <IconButton onPress={openEdit}>
          <MdEdit {...iconSize(16)} />
        </IconButton>
      </Show>

      <IconButton
        use:floating={{
          contextMenu: () => (
            <UserContextMenu
              user={props.user}
              member={props.member}
              channel={channel()}
            />
          ),
          contextMenuHandler: "click",
        }}
      >
        <MdMoreVert />
      </IconButton>
    </Actions>
  );
}

const Actions = styled("div", {
  base: {
    display: "flex",
    gap: "var(--gap-md)",
    justifyContent: "flex-end",
  },
  variants: {
    width: {
      3: {
        gridColumn: "1 / 4",
      },
      2: {
        gridColumn: "1 / 3",
      },
    },
  },
});
