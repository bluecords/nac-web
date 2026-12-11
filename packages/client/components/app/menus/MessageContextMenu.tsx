import { For, Match, Show, Switch, createSignal } from "solid-js";

import { Trans } from "@lingui-solid/solid/macro";
import { File, Message } from "stoat.js";

import { useClient, useUser } from "@revolt/client";
import { CustomEmoji, UnicodeEmoji } from "@revolt/markdown/emoji";
import { useModals } from "@revolt/modal";
import { useState } from "@revolt/state";
import {
  recordEmojiUsage,
  useQuickReactions,
} from "@revolt/ui/components/features/messaging/composition/picker/emojiUsage";
import { styled } from "styled-system/jsx";

import MdAdd from "@material-design-icons/svg/outlined/add.svg?component-solid";
import MdMoreHoriz from "@material-design-icons/svg/outlined/more_horiz.svg?component-solid";

import MdBadge from "@material-design-icons/svg/outlined/badge.svg?component-solid";
import MdContentCopy from "@material-design-icons/svg/outlined/content_copy.svg?component-solid";
import MdDelete from "@material-design-icons/svg/outlined/delete.svg?component-solid";
import MdDeleteSweep from "@material-design-icons/svg/outlined/delete_sweep.svg?component-solid";
import MdDownload from "@material-design-icons/svg/outlined/download.svg?component-solid";
import MdEdit from "@material-design-icons/svg/outlined/edit.svg?component-solid";
import MdLink from "@material-design-icons/svg/outlined/link.svg?component-solid";
import MdMarkChatUnread from "@material-design-icons/svg/outlined/mark_chat_unread.svg?component-solid";
import MdOpenInNew from "@material-design-icons/svg/outlined/open_in_new.svg?component-solid";
import MdPin from "@material-design-icons/svg/outlined/pin_invoke.svg?component-solid";
import MdReply from "@material-design-icons/svg/outlined/reply.svg?component-solid";
import MdReport from "@material-design-icons/svg/outlined/report.svg?component-solid";
import MdShare from "@material-design-icons/svg/outlined/share.svg?component-solid";

import MdDriveFileMove from "@material-symbols/svg-400/outlined/drive_file_move.svg?component-solid";
import MdSentimentContent from "@material-symbols/svg-400/outlined/sentiment_content.svg?component-solid";

import {
  ContextMenu,
  ContextMenuButton,
  ContextMenuDivider,
  ContextMenuSubMenu,
} from "./ContextMenu";

/**
 * Context menu for messages
 */
export function MessageContextMenu(props: {
  message?: Message;
  file?: File;
  /**
   * Phone long-press menu (Discord-style, ruled 2026-12-10): quick reactions on
   * top, a "+" that opens the full picker, and no moderation actions until
   * "More options" is pressed (the 2026-09-21 rule: none in the long-press).
   */
  quickReact?: { onAddReaction: () => void };
}) {
  const user = useUser();
  const quick = useQuickReactions(5);
  const [showModeration, setShowModeration] = createSignal(false);
  const moderation = () => !props.quickReact || showModeration();
  const canModerate = () =>
    !!props.message?.channel?.havePermission("ManageMessages");

  /**
   * Toggle a quick reaction (like tapping a reaction chip)
   */
  function quickReact(key: string, reaction: string) {
    const mine = props.message!.reactions.get(reaction)?.has(user()!.id);
    if (mine) {
      props.message!.unreact(reaction);
    } else {
      props.message!.react(reaction);
      recordEmojiUsage(key);
    }
  }
  const state = useState();
  const client = useClient();
  const { openModal, showError } = useModals();

  /**
   * Reply to this message
   */
  function reply() {
    state.draft.addReply(props.message!, user()!.id);
  }

  /**
   * Mark message as unread
   */
  function markAsUnread() {
    props.message!.ack(true, false, true);
  }

  /**
   * Copy message contents to clipboard
   */
  function copyText() {
    navigator.clipboard.writeText(props.message!.content);
  }

  /**
   * Report the message
   */
  function report() {
    openModal({
      type: "report_content",
      target: props.message!,
      client: client(),
    });
  }

  /**
   * Move the message to another channel
   */
  function moveMessage() {
    openModal({
      type: "move_message",
      message: props.message!,
    });
  }

  /**
   * Delete the message
   */
  function deleteMessage(ev: MouseEvent) {
    if (ev.shiftKey) {
      props.message!.delete();
    } else {
      openModal({
        type: "delete_message",
        message: props.message!,
      });
    }
  }

  /**
   * Copy message link to clipboard
   */
  function copyLink() {
    navigator.clipboard.writeText(
      `${location.origin}${
        props.message!.server ? `/server/${props.message!.server?.id}` : ""
      }/channel/${props.message!.channelId}/${props.message!.id}`,
    );
  }

  /**
   * Copy message id to clipboard
   */
  function copyId() {
    navigator.clipboard.writeText(props.message!.id);
  }

  /**
   * Opens the file preview in a new tab
   */
  function OpenFile() {
    window.open(props.file?.originalUrl, "_blank");
  }

  /**
   * Copies the link to the original url of the file
   */
  function CopyLink() {
    navigator.clipboard.writeText(props.file?.originalUrl ?? "");
  }

  return (
    <ContextMenu>
      <Show when={props.file}>
        <ContextMenuButton icon={MdOpenInNew} onClick={OpenFile}>
          <Trans>Open file</Trans>
        </ContextMenuButton>
        <ContextMenuButton icon={MdLink} onClick={CopyLink}>
          <Trans>Copy link</Trans>
        </ContextMenuButton>
        <a
          target="_blank"
          download={props.file?.filename}
          href={props.file?.originalUrl}
        >
          <ContextMenuButton icon={MdDownload}>
            <Trans>Save file</Trans>
          </ContextMenuButton>
        </a>

        <ContextMenuDivider />
      </Show>
      <Show when={props.message}>
        <Show
          when={
            props.quickReact && props.message!.channel?.havePermission("React")
          }
        >
          <QuickRow>
            <For each={quick()}>
              {(entry) => (
                <QuickButton
                  type="button"
                  aria-label={entry.text ?? entry.emoji?.name}
                  onClick={() => quickReact(entry.key, entry.reaction)}
                >
                  <Switch>
                    <Match when={entry.text}>
                      <UnicodeEmoji emoji={entry.text!} />
                    </Match>
                    <Match when={entry.emoji}>
                      <CustomEmoji id={entry.emoji!.id} />
                    </Match>
                  </Switch>
                </QuickButton>
              )}
            </For>
            <QuickButton
              type="button"
              aria-label="Add reaction"
              onClick={() => props.quickReact!.onAddReaction()}
            >
              <MdAdd />
            </QuickButton>
          </QuickRow>
          <ContextMenuDivider />
        </Show>
        <Show when={props.message!.channel?.havePermission("SendMessage")}>
          <ContextMenuButton icon={MdReply} onClick={reply}>
            <Trans>Reply</Trans>
          </ContextMenuButton>
        </Show>
        <ContextMenuButton icon={MdMarkChatUnread} onClick={markAsUnread}>
          <Trans>Mark as unread</Trans>
        </ContextMenuButton>
        <ContextMenuButton icon={MdContentCopy} onClick={copyText}>
          <Trans>Copy text</Trans>
        </ContextMenuButton>
        <ContextMenuDivider />
        <Show
          when={
            props.message!.author?.self &&
            props.message!.channel?.havePermission("SendMessage")
          }
        >
          <ContextMenuButton
            icon={MdEdit}
            onClick={() => state.draft.setEditingMessage(props.message!)}
          >
            <Trans>Edit message</Trans>
          </ContextMenuButton>
        </Show>
        <Show
          when={
            props.message!.channel?.type === "DirectMessage" ||
            (moderation() &&
              props.message!.channel?.havePermission("ManageMessages"))
          }
        >
          <ContextMenuButton
            icon={MdPin}
            onClick={() => {
              if (props.message!.pinned) {
                props.message!.unpin().catch(showError);
              } else {
                props.message!.pin().catch(showError);
              }
            }}
          >
            <Switch fallback={<Trans>Pin message</Trans>}>
              <Match when={props.message!.pinned}>
                <Trans>Unpin message</Trans>
              </Match>
            </Switch>
          </ContextMenuButton>
        </Show>
        <Show when={props.message!.reactions.size}>
          <ContextMenuButton
            symbol={MdSentimentContent}
            onClick={() =>
              openModal({ type: "reactions_list", message: props.message! })
            }
          >
            <Trans>View reactions</Trans>
          </ContextMenuButton>
        </Show>
        <Show
          when={
            moderation() &&
            props.message!.reactions.size &&
            props.message!.channel?.havePermission("ManageMessages")
          }
        >
          <ContextMenuSubMenu
            icon={MdDeleteSweep}
            onClick={() => props.message!.clearReactions()}
            destructive
            buttonContent={<Trans>Remove reaction</Trans>}
          >
            <For each={[...props.message!.reactions.keys()]}>
              {(key) => (
                <ContextMenuButton
                  onClick={() => props.message!.unreact(key, true)}
                >
                  <Switch fallback={<UnicodeEmoji emoji={key} />}>
                    <Match when={key.length === 26}>
                      <CustomEmoji id={key} />
                    </Match>
                  </Switch>
                </ContextMenuButton>
              )}
            </For>
          </ContextMenuSubMenu>
        </Show>
        <Show
          when={
            moderation() &&
            props.message!.reactions.size &&
            props.message!.channel?.havePermission("ManageMessages")
          }
        >
          <ContextMenuButton
            symbol={MdSentimentContent}
            onClick={() => props.message!.clearReactions()}
            destructive
          >
            <Trans>Remove all reactions</Trans>
          </ContextMenuButton>
        </Show>
        <Show
          when={
            moderation() &&
            props.message!.server &&
            props.message!.channel?.havePermission("ManageMessages")
          }
        >
          <ContextMenuButton symbol={MdDriveFileMove} onClick={moveMessage}>
            <Trans>Move to channel</Trans>
          </ContextMenuButton>
        </Show>
        <Show
          when={
            props.message!.author?.self ||
            (moderation() &&
              props.message!.channel?.havePermission("ManageMessages"))
          }
        >
          <ContextMenuButton
            icon={MdDelete}
            onClick={deleteMessage}
            destructive
          >
            <Trans>Delete message</Trans>
          </ContextMenuButton>
        </Show>
        <Show when={!props.message!.author?.self}>
          <ContextMenuButton icon={MdReport} onClick={report} destructive>
            <Trans>Report message</Trans>
          </ContextMenuButton>
        </Show>
        <ContextMenuDivider />
        <ContextMenuButton icon={MdShare} onClick={copyLink}>
          <Trans>Copy link</Trans>
        </ContextMenuButton>
        <Show when={state.settings.getValue("advanced:copy_id")}>
          <ContextMenuButton icon={MdBadge} onClick={copyId}>
            <Trans>Copy message ID</Trans>
          </ContextMenuButton>
        </Show>
        <Show when={!moderation() && canModerate()}>
          <ContextMenuButton
            icon={MdMoreHoriz}
            onClick={(e: MouseEvent) => {
              // Keep the menu open. FloatingManager's dismiss listener sits on
              // document next to Solid's delegated handler, so only
              // stopImmediatePropagation reaches it (as ContextMenuSubMenu).
              e.stopImmediatePropagation();
              setShowModeration(true);
            }}
          >
            <Trans>More options</Trans>
          </ContextMenuButton>
        </Show>
      </Show>
    </ContextMenu>
  );
}

const QuickRow = styled("div", {
  base: {
    display: "flex",
    gap: "var(--gap-sm)",
    padding: "var(--gap-sm) var(--gap-md)",
    justifyContent: "space-between",
  },
});

const QuickButton = styled("button", {
  base: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    width: "40px",
    height: "40px",
    flexShrink: 0,
    border: "none",
    borderRadius: "50%",
    cursor: "pointer",
    fontSize: "24px",
    color: "var(--md-sys-color-on-surface)",
    fill: "var(--md-sys-color-on-surface)",
    background: "var(--md-sys-color-surface-container-highest)",
    "& img": { width: "24px", height: "24px" },
    "& svg": { width: "24px", height: "24px" },
  },
});
