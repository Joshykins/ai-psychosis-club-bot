import assert from 'node:assert/strict'
import { InteractionResponseType, MessageFlags, Routes } from 'discord.js'
import { test } from 'vitest'
import { palette, templates } from '../content.js'
import { body, openClub, openPicker } from './club.js'

test('Discord command → form → private preview → edited preview → public post', async () => {
  const { discord, owner, general, startBot, sent, store } = await openClub()
  await startBot()
  const preview = await owner.runCommand(general, 'club rules', {}, {})
  assert.equal(preview.flags, MessageFlags.Ephemeral)
  assert.equal(preview.embeds[0].title, templates.rules.title)
  await owner.click(preview, 'Edit', { [body]: 'Revised house rules' })
  assert.deepEqual(discord.messages(general), [])
  await owner.click(preview, 'Publish')
  const post = await discord.waitForMessage(general, 'Revised house rules')
  assert.deepEqual(discord.messages(general), [post])
  assert.deepEqual(post.components, [])
  assert.deepEqual(sent(general)[0].allowed_mentions, { parse: [] })
  assert.match(preview.content, /View post/)
  assert.deepEqual(store().data.roles, {})
  const next = await owner.runCommand(general, 'club rules', {}, {})
  assert.equal(next.embeds[0].description, 'Revised house rules')
  assert.match(next.content, /Update in/)
})

test('Discord sends permissionless role creation and single-role PUT and DELETE requests', async () => {
  const { server, alice, picker, requests, store } = await openPicker()
  const created = requests.filter(
    ({ method, path }) => method === 'POST' && path === Routes.guildRoles(server.id),
  )
  assert.deepEqual(
    created.map(({ body }) => [body.permissions, body.mentionable, body.colors.primary_color]),
    palette.map(({ color }) => ['0', false, color]),
  )
  await alice.select(picker, 'Red · Refused')
  requests.length = 0
  const reply = await alice.select(picker, 'Blue · Regenerate')
  // Discord waits three seconds for this, and the role change can take longer.
  const [callback] = requests.filter(({ path }) => path.endsWith('/callback'))
  assert.equal(callback.body.type, InteractionResponseType.DeferredChannelMessageWithSource)
  assert.equal(callback.body.data.flags, MessageFlags.Ephemeral)
  assert.equal(reply.flags, MessageFlags.Ephemeral)
  assert.match(reply.embeds[0].description, /Blue · Regenerate/)
  const { red, blue } = store().data.roles
  const memberPath = Routes.guildMember(server.id, alice.id)
  assert.deepEqual(
    requests
      .filter(({ method, path }) => method !== 'GET' && path.startsWith(memberPath))
      .map(({ method, path }) => [method, path]),
    [
      ['PUT', Routes.guildMemberRole(server.id, alice.id, blue)],
      ['DELETE', Routes.guildMemberRole(server.id, alice.id, red)],
    ],
  )
})
