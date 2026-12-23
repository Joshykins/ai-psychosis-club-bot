import test from 'node:test'
import assert from 'node:assert/strict'
import {
  Client,
  ClientUser,
  Guild,
  ChatInputCommandInteraction,
  ModalSubmitInteraction,
  ButtonInteraction,
  MessageFlags,
  Partials,
} from 'discord.js'
import { ensurePalette, setColor } from '../colors.js'
import { palette, templates } from '../content.js'
import { clubHandlers } from '../interactions.js'

const clubId = '100000000000000000'

// Exercise discord.js serialization and parsing on both sides of the modal.
// Stub only the HTTP boundary. No gateway connection or real credentials.
test('Discord command → form → private preview → edited preview → public post', async (t) => {
  const client = new Client({ intents: [] })
  t.after(() => client.destroy())
  const bot = { id: '100000000000000001', username: 'HalluciNate', bot: true }
  const owner = { id: '100000000000000002', username: 'Owner' }
  const channel = { id: '100000000000000003', type: 0, guild_id: clubId, permission_overwrites: [] }
  client.user = new ClientUser(client, bot)
  const guild = new Guild(client, {
    id: clubId,
    owner_id: owner.id,
    channels: [channel],
    roles: [
      { id: clubId, name: 'everyone', permissions: '8', position: 0, colors: { primary_color: 0 } },
    ],
    members: [{ user: bot, roles: [] }],
  })
  client.guilds.cache.set(clubId, guild)
  const base = {
    id: '100000000000000004',
    application_id: bot.id,
    guild_id: clubId,
    channel,
    member: { user: owner, roles: [], permissions: '8' },
    token: 'mock',
    entitlements: [],
    authorizing_integration_owners: { 0: clubId },
  }
  const preview = { id: '100000000000000005', channel_id: channel.id, author: bot, type: 0 }
  const posts = []
  let callback, receipt
  client.rest.post = async (path, { body }) => {
    if (path.startsWith('/interactions/')) {
      callback = JSON.parse(JSON.stringify(body))
    } else {
      posts.push(body)
      return JSON.parse(JSON.stringify({ ...preview, ...body, id: '100000000000000006' }))
    }
  }
  client.rest.patch = async (path, { body }) => {
    receipt = body
    return JSON.parse(JSON.stringify({ ...preview, ...body }))
  }
  const store = {
    data: { posts: {} },
    update(changes) {
      Object.assign(this.data, changes)
    },
  }
  const { interaction: handle } = clubHandlers(store, clubId)
  const command = () =>
    new ChatInputCommandInteraction(client, {
      ...base,
      type: 2,
      data: { type: 1, name: 'club', options: [{ type: 1, name: 'rules' }] },
    })
  const submit = (message) =>
    new ModalSubmitInteraction(client, {
      ...base,
      type: 5,
      data: callback.data,
      ...(message && { message }),
    })
  const button = (index) =>
    new ButtonInteraction(client, {
      ...base,
      type: 3,
      message: preview,
      data: { custom_id: preview.components[0].components[index].custom_id, component_type: 2 },
    })

  await handle(command())
  assert.equal(callback.type, 9)
  assert.equal(callback.data.components[0].component.value, templates.rules.title)
  await handle(submit())
  assert.equal(callback.data.flags, MessageFlags.Ephemeral)
  Object.assign(preview, callback.data)
  await handle(button(1))
  assert.equal(callback.type, 9)
  callback.data.components[1].component.value = 'Revised house rules'
  await handle(submit(preview))
  assert.equal(callback.type, 7)
  Object.assign(preview, callback.data)
  assert.equal(posts.length, 0)
  await handle(button(0))
  assert.equal(posts.length, 1)
  assert.equal(posts[0].embeds[0].description, 'Revised house rules')
  assert.deepEqual(posts[0].components, [])
  assert.deepEqual(posts[0].allowed_mentions, { parse: [] })
  assert.match(receipt.content, /View post/)
  await handle(command())
  assert.equal(callback.data.components[1].component.value, 'Revised house rules')
  assert.match(callback.data.custom_id, /:100000000000000006$/)
})

test('Discord sends permissionless role creation and single-role PUT and DELETE requests', async (t) => {
  const client = new Client({ intents: [], partials: [Partials.Message, Partials.Reaction] })
  t.after(() => client.destroy())
  const bot = { id: '100000000000000001', username: 'HalluciNate', bot: true }
  const user = { id: '100000000000000002', username: 'Member' }
  client.user = new ClientUser(client, bot)
  const roles = [
    { id: clubId, name: '@everyone', permissions: '0', position: 0, colors: { primary_color: 0 } },
    {
      id: '100000000000000003',
      name: 'HalluciNate',
      permissions: '268435456',
      position: 10,
      colors: { primary_color: 0 },
    },
  ]
  const channelId = '100000000000000004'
  const guild = new Guild(client, {
    id: clubId,
    roles,
    channels: [{ id: channelId, type: 0, guild_id: clubId, permission_overwrites: [] }],
    members: [{ user: bot, roles: [roles[1].id] }],
  })
  client.guilds.cache.set(clubId, guild)
  const store = {
    data: { roles: {} },
    update(changes) {
      Object.assign(this.data, changes)
    },
  }
  const base = `/guilds/${clubId}`
  const memberPath = `${base}/members/${user.id}`
  client.rest.get = async (path) => {
    if (path === base + '/roles') return roles
    assert.equal(path, memberPath)
    return { user, roles: [store.data.roles.red] }
  }
  client.rest.post = async (path, { body }) => {
    assert.equal(path, base + '/roles')
    const payload = JSON.parse(JSON.stringify(body))
    assert.equal(payload.permissions, '0')
    assert.equal(payload.colors.primary_color, palette[roles.length - 2].color)
    const role = {
      ...payload,
      id: String(100000000000000010n + BigInt(roles.length)),
      position: roles.length,
    }
    roles.push(role)
    return role
  }
  const changes = []
  client.rest.put = async (path) => changes.push(['add', path])
  client.rest.delete = async (path) => changes.push(['remove', path])
  client.rest.patch = async () =>
    assert.fail('Should not overwrite the member’s complete role list')
  await ensurePalette(guild, store)
  await setColor(guild, user.id, 'green', store)
  assert.deepEqual(changes, [
    ['add', memberPath + '/roles/' + store.data.roles.green],
    ['remove', memberPath + '/roles/' + store.data.roles.red],
  ])

  // A cold gateway cache has no message or prior user. Exercise discord.js's
  // actual partial reaction and its member-specific DELETE endpoint.
  changes.length = 0
  const messageId = '100000000000000005'
  store.update({ posts: { ['roles:' + channelId]: { id: messageId } } })
  const { reaction, user: actor } = client.actions.MessageReactionAdd.handle({
    guild_id: clubId,
    channel_id: channelId,
    message_id: messageId,
    user_id: user.id,
    member: { user, roles: [store.data.roles.red] },
    emoji: { id: null, name: '🔄' },
  })
  assert.equal(reaction.message.partial, true)
  await clubHandlers(store, clubId).reactionAdd(reaction, actor)
  assert.deepEqual(changes, [
    ['add', memberPath + '/roles/' + store.data.roles.blue],
    ['remove', memberPath + '/roles/' + store.data.roles.red],
    [
      'remove',
      `/channels/${channelId}/messages/${messageId}/reactions/${encodeURIComponent('🔄')}/${user.id}`,
    ],
  ])
})
