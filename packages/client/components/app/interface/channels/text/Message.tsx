import { For, Match, Show, Switch, createSignal, onMount } from "solid-js";

import { useLingui } from "@lingui-solid/solid/macro";
import { Message as MessageInterface, WebsiteEmbed } from "stoat.js";
import { cva } from "styled-system/css";
import { styled } from "styled-system/jsx";
import { decodeTime } from "ulid";

import { SYSTEM_USER_ID, isNotFound, useClient } from "@revolt/client";
import { useTime } from "@revolt/i18n";
import { Markdown } from "@revolt/markdown";
import { useModals } from "@revolt/modal";
import { useState } from "@revolt/state";
import {
  Attachment,
  Avatar,
  Embed,
  LinkFallbackCard,
  MessageContainer,
  MessageReply,
  Reactions,
  SystemMessage,
  SystemMessageIcon,
  Tooltip,
  Username,
} from "@revolt/ui";
import { Symbol } from "@revolt/ui/components/utils/Symbol";

import { startsWithPackPUA } from "@revolt/markdown/emoji/UnicodeEmoji";
import { CompositionMediaPicker } from "@revolt/ui/components/features/messaging/composition/picker";
import { isFinePointer } from "@revolt/ui/components/features/messaging/composition/picker/pointer";

import { MessageContextMenu } from "../../../menus/MessageContextMenu";
import {
  floatingUserMenus,
  floatingUserMenusFromMessage,
} from "../../../menus/UserContextMenu";

import { EditMessage } from "./EditMessage";

/**
 * Regex for matching URLs
 */
const RE_URL =
  /[(http(s)?)://(www.)?a-zA-Z0-9@:%._+~#=]{2,256}\.[a-z]{2,6}\b([-a-zA-Z0-9@:%_+.~#?&//=]*)/;

interface Props {
  /**
   * Message
   */
  message: MessageInterface;

  /**
   * Whether this is the tail of another message
   */
  tail?: boolean;

  /**
   * Whether to highlight this message
   */
  highlight?: boolean;

  /**
   * Whether to replace content with editor
   */
  editing?: boolean;

  /**
   * Whether this message is a link
   */
  isLink?: boolean;

  /**
   * Reply ids to leave out of the reply-context header.
   *
   * The forum thread view sets this to the root post id: every reply in a
   * thread points at the root, so rendering "replying to <root>" on each one
   * is just noise. Replies to another reply still show.
   */
  omitReplyIds?: string[];
}

/**
 * Authors already requested by the safety net in Message, so a long list of
 * messages by one unseen person makes one request.
 */
const requestedAuthors = new Set<string>();

/**
 * Render a Message with or without a tail
 */
export function Message(props: Props) {
  const dayjs = useTime();
  const state = useState();
  const { t } = useLingui();
  const client = useClient();
  const { openModal } = useModals();

  // Safety net for any loader that returns messages without their authors
  // (search, pins, anything added later): fetch an author this device has
  // never seen, once, so the message is never shown nameless.
  onMount(() => {
    const id = props.message.authorId;
    if (!id || id === SYSTEM_USER_ID) return;
    if (props.message.webhook || props.message.author) return;
    if (requestedAuthors.has(id)) return;
    requestedAuthors.add(id);
    client()
      .users.fetch(id)
      // a NotFound stays in the set (asking again won't help); anything else
      // (offline, ratelimited) may be retried by a later render
      .catch((error) => {
        if (!isNotFound(error)) requestedAuthors.delete(id);
      });
  });

  const [isHovering, setIsHovering] = createSignal(false);

  /**
   * Determine whether this message only contains a GIF / sole media link.
   *
   * Hides the raw URL text when the whole message is just a media link:
   *  - tenor / giphy "Website" GIF embeds, or
   *  - direct image/GIF URLs (e.g. giphy `media*.giphy.com/.../giphy.gif`,
   *    which January embeds as type "Image"). Without the "Image" case these
   *    leaked the long giphy URL above the rendered GIF.
   */
  const isOnlyGIF = () => {
    const embed = props.message.embeds?.[0];
    if (!embed || props.message.embeds!.length !== 1) return false;

    const isMedia =
      embed.type === "Image" ||
      (embed.type === "Website" &&
        ((embed as WebsiteEmbed).specialContent?.type === "GIF" ||
          (embed as WebsiteEmbed).originalUrl?.startsWith(
            "https://tenor.com",
          )));

    return (
      !!isMedia &&
      !!props.message.content &&
      !props.message.content.replace(RE_URL, "").length
    );
  };

  /**
   * React with an emoji
   * @param emoji Emoji
   */
  const react = (emoji: string) => props.message.react(emoji);

  /**
   * Remove emoji reaction
   * @param emoji Emoji
   */
  const unreact = (emoji: string) => props.message.unreact(emoji);

  // Phone: the long-press menu's "+" opens the full emoji picker. The picker
  // lives here, not in the menu, because the menu closes on that tap.
  // Mounted only once it is first wanted, so phones do not carry one idle
  // picker per message.
  const [pickerWanted, setPickerWanted] = createSignal(false);
  let openReactionPicker: (() => void) | undefined;

  return (
    <MessageContainer
      message={props.message}
      onHover={setIsHovering}
      username={
        <div use:floating={floatingUserMenusFromMessage(props.message)}>
          <Username
            username={props.message.username}
            colour={props.message.roleColour!}
          />
        </div>
      }
      avatar={
        <div
          class={avatarContainer()}
          use:floating={floatingUserMenusFromMessage(props.message)}
        >
          <Avatar
            size={36}
            src={
              isHovering()
                ? props.message.animatedAvatarURL
                : props.message.avatarURL
            }
            fallback={props.message.username}
          />
        </div>
      }
      // Phone, Discord-style (ruled 2026-12-10, replaces the 2026-09-21 "no
      // long-press menu"): a tap never moves anything, a long-press opens this
      // menu with quick reactions on top. There is no pop-up toolbar on touch
      // (Container.tsx): it shifted the post mid-tap and taps hit the wrong
      // thing. Right-click on desktop is unchanged.
      contextMenu={
        isFinePointer()
          ? () => <MessageContextMenu message={props.message} />
          : () => (
              <MessageContextMenu
                message={props.message}
                quickReact={{
                  onAddReaction: () =>
                    openReactionPicker
                      ? openReactionPicker()
                      : setPickerWanted(true),
                }}
              />
            )
      }
      timestamp={props.message.createdAt}
      edited={props.message.editedAt}
      mentioned={props.message.mentioned}
      highlight={props.highlight}
      editing={props.editing}
      isLink={props.isLink}
      tail={props.tail || state.settings.getValue("appearance:compact_mode")}
      header={
        <Show when={props.message.replyIds}>
          <For
            each={
              props.omitReplyIds
                ? props.message.replyIds!.filter(
                    (id) => !props.omitReplyIds!.includes(id),
                  )
                : props.message.replyIds
            }
          >
            {(reply_id) => {
              /**
               * Signal the actual message
               */
              const message = () => client().messages.get(reply_id);

              onMount(() => {
                if (!message()) {
                  props.message.channel!.fetchMessage(reply_id);
                }
              });

              return (
                <MessageReply
                  mention={props.message.mentionIds?.includes(
                    message()!.authorId!,
                  )}
                  message={message()}
                />
              );
            }}
          </For>
        </Show>
      }
      info={
        <Switch fallback={<div />}>
          <Match when={props.message.iconRole}>
            <Tooltip content={props.message.iconRole!.name} placement="top">
              <Avatar
                size={16}
                shape="rounded-square"
                src={props.message.iconRole!.icon?.previewUrl}
              />
            </Tooltip>
          </Match>
          <Match
            when={
              props.message.masquerade &&
              props.message.authorId === "01FHGJ3NPP7XANQQH8C2BE44ZY"
            }
          >
            <Tooltip
              content={t`Message was sent on another platform`}
              placement="top"
            >
              <Symbol size={16}>link</Symbol>
            </Tooltip>
          </Match>
          <Match when={props.message.author?.privileged}>
            <Tooltip content={t`Official Communication`} placement="top">
              <Symbol size={16}>brightness_alert</Symbol>
            </Tooltip>
          </Match>
          <Match when={props.message.author?.bot}>
            <Tooltip content={t`Bot`} placement="top">
              <Symbol size={16} fill>
                smart_toy
              </Symbol>
            </Tooltip>
          </Match>
          <Match when={props.message.webhook}>
            <Tooltip content={t`Webhook`} placement="top">
              <Symbol size={16} fill>
                cloud
              </Symbol>
            </Tooltip>
          </Match>
          <Match when={props.message.isSuppressed}>
            <Tooltip content={t`Silent`} placement="top">
              <Symbol size={16} fill>
                notifications_off
              </Symbol>
            </Tooltip>
          </Match>
          <Match
            when={
              props.message.authorId &&
              dayjs().diff(decodeTime(props.message.authorId), "day") < 1
            }
          >
            <NewUser>
              <Tooltip content={t`New to NAC`} placement="top">
                <Symbol size={16} fill>
                  spa
                </Symbol>
              </Tooltip>
            </NewUser>
          </Match>
          <Match
            when={
              props.message.member &&
              dayjs().diff(props.message.member.joinedAt, "day") < 1
            }
          >
            <NewUser>
              <Tooltip content={t`New to the server`} placement="top">
                <Symbol size={16}>spa</Symbol>
              </Tooltip>
            </NewUser>
          </Match>
          {/* <Match when={props.message.authorId === "01EX2NCWQ0CHS3QJF0FEQS1GR4"}>
            <span />
            <span>placeholder &middot; </span>
          </Match> */}
        </Switch>
      }
      compact={
        !!props.message.systemMessage ||
        state.settings.getValue("appearance:compact_mode")
      }
      infoMatch={
        <Match when={props.message.systemMessage}>
          <SystemMessageIcon
            systemMessage={props.message.systemMessage!}
            createdAt={props.message.createdAt}
            isServer={!!props.message.server}
          />
        </Match>
      }
    >
      <Show when={props.message.systemMessage}>
        <SystemMessage
          systemMessage={props.message.systemMessage!}
          menuGenerator={(user) =>
            user
              ? floatingUserMenus(
                  user!,
                  // may be undefined here; the card and menu fetch it
                  props.message.server?.getMember(user!.id),
                )
              : {}
          }
          isServer={!!props.message.server}
        />
      </Show>
      <Switch>
        <Match when={props.editing}>
          <EditMessage message={props.message} />
        </Match>
        <Match when={props.message.content && !isOnlyGIF()}>
          <BreakText>
            <Markdown content={props.message.content!} />
          </BreakText>
        </Match>
      </Switch>
      <Show when={props.message.attachments}>
        <For each={props.message.attachments}>
          {(attachment) => (
            <Attachment message={props.message} file={attachment} />
          )}
        </For>
      </Show>
      <Show when={props.message.embeds}>
        <For each={props.message.embeds}>
          {(embed) => <Embed embed={embed} />}
        </For>
      </Show>
      <Show when={!props.editing && !props.message.embeds?.length}>
        <LinkFallbackCard
          content={props.message.content}
          since={
            props.message.editedAt
              ? new Date(props.message.editedAt)
              : props.message.createdAt
          }
        />
      </Show>
      <Show when={!isFinePointer() && pickerWanted()}>
        <CompositionMediaPicker
          onMessage={(content) =>
            props.message?.channel?.sendMessage({
              content,
              replies: [{ id: props.message.id, mention: true }],
            })
          }
          onTextReplacement={(emoji) =>
            react(
              emoji.startsWith(":")
                ? emoji.slice(1, emoji.length - 1)
                : startsWithPackPUA(emoji)
                  ? emoji.slice(1)
                  : emoji,
            )
          }
        >
          {(trigger) => {
            openReactionPicker = () => trigger.onClickEmoji();
            // First open: this mounted because "+" was pressed.
            queueMicrotask(() => trigger.onClickEmoji());
            // Anchor inside THIS message (the same message can be on screen
            // twice, e.g. search results, so no getElementById).
            return <span ref={trigger.ref} style={{ display: "block" }} />;
          }}
        </CompositionMediaPicker>
      </Show>
      <Reactions
        reactions={props.message.reactions as never as Map<string, Set<string>>}
        interactions={props.message.interactions}
        onViewReactions={(emoji) =>
          openModal({
            type: "reactions_list",
            message: props.message,
            emoji,
          })
        }
        userId={client().user!.id}
        addReaction={react}
        removeReaction={unreact}
        sendGIF={(content) =>
          props.message?.channel?.sendMessage({
            content,
            replies: [{ id: props.message.id, mention: true }],
          })
        }
      />
    </MessageContainer>
  );
}

/**
 * New user indicator
 */
const NewUser = styled("div", {
  base: {
    fill: "var(--md-sys-color-primary)",
  },
});

/**
 * Avatar container
 */
const avatarContainer = cva({
  base: {
    height: "fit-content",
    borderRadius: "var(--borderRadius-circle)",
  },
});

/**
 * Break all text and prevent overflow from math blocks
 */
const BreakText = styled("div", {
  base: {
    wordBreak: "break-word",

    "& .math": {
      overflowX: "auto",
      overflowY: "hidden",
      maxHeight: "100vh",
    },
  },
});
