import { For, Show, createMemo, createSignal } from "solid-js";

import { Trans, useLingui } from "@lingui-solid/solid/macro";
import { useQuery } from "@tanstack/solid-query";
import { Channel, ServerMember } from "stoat.js";

import { memberRoles, setMemberRole, useClient } from "@revolt/client";
import { useModals } from "@revolt/modal";
import { Avatar, Button, Column, Row, Text, TextField } from "@revolt/ui";

import {
  PARTICIPATION_ALLOW,
  accessRoleName,
  addCandidates,
  findAccessRole,
} from "./peopleAccess";

/**
 * "People" on a channel's access screen: give specific people a channel
 * without giving them admin rights. See `peopleAccess.ts` for why this is a
 * per-channel access role underneath (a channel can only be set per
 * role, never per person).
 */
export function ChannelPeople(props: { context: Channel }) {
  const { t } = useLingui();
  const client = useClient();
  const { showError } = useModals();

  const server = () => props.context.server;
  const [search, setSearch] = createSignal("");
  const [busy, setBusy] = createSignal(false);

  // Creating the role, allowing it on this channel and handing it out: the
  // API checks one of these for each step, so all three are needed.
  const allowed = () =>
    !!server()?.havePermission("ManageRole") &&
    !!server()?.havePermission("AssignRoles") &&
    props.context.havePermission("ManagePermissions");

  const members = useQuery(() => ({
    queryKey: ["members", props.context.server?.id],
    async queryFn() {
      const s = props.context.server!;
      // `false` = include offline members, same as the Members screen.
      await s.syncMembers(false);
      return client().serverMembers.filter(
        (member) => member.id.server === s.id,
      );
    },
    enabled: allowed(),
  }));

  /** The access role this channel already has, if any. */
  const accessRole = createMemo(() =>
    findAccessRole(
      server()?.orderedRoles ?? [],
      props.context,
      server()?.channels ?? [],
    ),
  );

  /** People who currently hold it. */
  const holders = createMemo(() => {
    const role = accessRole();
    if (!role) return [] as ServerMember[];
    return (members.data ?? []).filter((m) => memberRoles(m).includes(role.id));
  });

  const candidates = createMemo(() =>
    addCandidates(
      members.data ?? [],
      new Set(holders().map((m) => m.id.user)),
      search(),
    ),
  );

  /**
   * The new role reaches this client over the socket. Handing it out before
   * then would silently drop it, and another add would make a second role.
   */
  async function untilKnown(roleId: string) {
    for (let waited = 0; accessRole()?.id !== roleId; waited += 100) {
      if (waited >= 5000) {
        throw new Error("The access role is not ready yet. Please try again.");
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }

  async function add(member: ServerMember) {
    setBusy(true);
    try {
      let roleId = accessRole()?.id;

      if (!roleId) {
        // First person for this channel: make the role, then allow it here.
        const created = await server()!.createRole(
          accessRoleName(props.context.name),
        );
        try {
          await props.context.setPermissions(created.id, {
            allow: Number(PARTICIPATION_ALLOW),
            deny: 0,
          });
        } catch (error) {
          // Without its channel setting the role can never be found again, so
          // every retry would leave another stray one behind.
          await server()!
            .deleteRole(created.id)
            .catch(() => {});
          throw error;
        }
        roleId = created.id;
        await untilKnown(roleId);
      }

      await setMemberRole(member, roleId, true);
      setSearch("");
      await members.refetch();
    } catch (error) {
      showError(error);
    } finally {
      setBusy(false);
    }
  }

  async function remove(member: ServerMember) {
    const role = accessRole();
    if (!role) return;

    setBusy(true);
    try {
      await setMemberRole(member, role.id, false);
      await members.refetch();
    } catch (error) {
      showError(error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Show when={allowed()}>
      <Column gap="sm">
        <Text class="label">
          <Trans>People</Trans>
        </Text>
        <Text class="body">
          <Trans>
            Give specific people this channel. They can read and take part
            normally but get no admin rights. They are given an access role
            named after this channel, which shows on their profile.
          </Trans>
        </Text>

        <For each={holders()}>
          {(member) => (
            <Row align gap="sm">
              <Avatar
                src={member.avatarURL ?? member.user?.avatarURL}
                fallback={member.displayName}
                size={32}
              />
              <Column gap="none">
                <Text class="body">{member.displayName}</Text>
                <Text class="label">{member.user?.username}</Text>
              </Column>
              <Button
                variant="text"
                isDisabled={busy()}
                onPress={() => remove(member)}
              >
                <Trans>Remove</Trans>
              </Button>
            </Row>
          )}
        </For>
        <Show when={!members.isLoading && holders().length === 0}>
          <Text class="body">
            <Trans>No one added yet.</Trans>
          </Text>
        </Show>

        <TextField
          label={t`Add someone by name, username or ID`}
          value={search()}
          onInput={(e) => setSearch(e.currentTarget.value)}
        />
        <For each={candidates()}>
          {(member) => (
            <Row align gap="sm">
              <Avatar
                src={member.avatarURL ?? member.user?.avatarURL}
                fallback={member.displayName}
                size={32}
              />
              <Column gap="none">
                <Text class="body">{member.displayName}</Text>
                <Text class="label">{member.user?.username}</Text>
              </Column>
              <Button isDisabled={busy()} onPress={() => add(member)}>
                <Trans>Add</Trans>
              </Button>
            </Row>
          )}
        </For>
      </Column>
    </Show>
  );
}
