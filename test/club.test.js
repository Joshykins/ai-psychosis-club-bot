import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Collection, PermissionFlagsBits as P, RESTJSONErrorCodes } from 'discord.js'
import { colorRoleName, palette, templates, welcomes } from '../content.js'
import { assignJoinColor, ensurePalette, onColorReaction, paintRole, setColor } from '../colors.js'
import { onJoin, pickWelcome } from '../welcome.js'
import { postKind, preview, publish } from '../posts.js'
import { openStore } from '../store.js'
import { commands, clubHandlers } from '../interactions.js'

const clubId = '100000000000000000'

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'hallucinate-'))
  t.after(() => rmSync(dir, { force: true, recursive: true }))
  const store = openStore(dir)
  const roles = new Collection()
  const held = new Collection()
  const member = {
    id: 'person',
    user: { bot: false },
    displayAvatarURL: () => 'https://example.org/person.png',
    roles: {
      cache: held,
      add: async (id) => held.set(id, roles.get(id)),
      remove: async (id) => held.delete(id),
    },
    permissions: { has: () => true },
  }
  const guild = (member.guild = {
    id: clubId,
    channels: { cache: new Collection() },
    members: { fetch: async () => member, me: member },
    roles: {
      fetch: async () => roles,
      create: async (options) => {
        assert.deepEqual(options.permissions, [])
        assert.equal(options.mentionable, false)
        const role = {
          id: String(roles.size + 1),
          name: options.name,
          editable: true,
          permissions: { bitfield: 0n },
          colors: options.colors,
        }
        roles.set(role.id, role)
        return role
      },
    },
  })
  const sent = []
  const reactions = []
  const channel = {
    id: '123',
    type: 0,
    guild,
    permissionsFor: () => ({ has: () => true }),
    send: async (payload) => {
      sent.push(payload)
      return {
        id: String(sent.length),
        url: 'https://discord.com/1',
        react: (emoji) => reactions.push(emoji),
      }
    },
  }
  guild.channels.cache.set(channel.id, channel)
  return { dir, store, roles, guild, member, held, channel, sent, reactions }
}

test('welcomes use the avatar, three distinct reactions and never repeat after restart', async (t) => {
  const { dir, member, store, channel, sent, reactions } = fixture(t)
  await onJoin(member, store, clubId)
  store.update({ welcomeChannel: channel.id })
  await onJoin({ ...member, user: { bot: true } }, store, clubId)
  await onJoin({ ...member, guild: { id: 'elsewhere' } }, store, clubId)
  assert.equal(sent.length, 0)
  await onJoin(member, store, clubId)
  await onJoin(member, openStore(dir), clubId)
  assert.notEqual(sent[0].embeds[0].description, sent[1].embeds[0].description)
  assert.match(sent[0].embeds[0].description, /<@person>/)
  assert.equal(sent[0].embeds[0].thumbnail.url, member.displayAvatarURL())
  assert.equal(reactions[0], '👋')
  assert.equal(new Set(reactions.slice(0, 3)).size, 3)
  for (const [index, text] of welcomes.entries()) {
    assert.equal(text.split('{user}').length, 2)
    assert.notEqual(pickWelcome(index), index)
  }
})

test('a human join gets one random cosmetic role even with welcomes paused', async (t) => {
  const { member, guild, store, roles, held, sent, dir } = fixture(t)
  const { joinColor } = clubHandlers(store, clubId)
  await joinColor(member)
  assert.equal(roles.size, 0)
  await ensurePalette(guild, store)
  assert.deepEqual(
    [...roles.values()].map((role) => role.name),
    [
      '🚫 Refused',
      '🚀 Game Changer',
      '💡 Absolutely!',
      '✅ Noted',
      '🤖 As an AI',
      '🔄 Regenerate',
      '🧠 Thinking…',
      '✨ Certainly!',
    ],
  )
  held.set('staff', { colors: { primaryColor: 0 } })
  await joinColor({ ...member, user: { bot: true } })
  await joinColor({ ...member, guild: { ...guild, id: 'other' } })
  await joinColor({ ...member, pending: true })
  assert.deepEqual([...held.keys()], ['staff'])
  await Promise.all([joinColor(member), joinColor(member)])
  assert.equal(held.size, 2)
  assert.ok(Object.values(store.data.roles).includes([...held.keys()][1]))
  assert.equal(sent.length, 0)
  await setColor(guild, member.id, 'pink', store)
  await joinColor(member)
  assert.deepEqual([...held.keys()], ['staff', store.data.roles.pink])
  await setColor(guild, member.id, 'reset', store)
  await clubHandlers(openStore(dir), clubId).setupPicker(guild)
  assert.deepEqual([...held.keys()], ['staff'])
})

test('join colors recheck membership and never assign a repurposed role', async (t) => {
  const { member, guild, store, roles, held } = fixture(t)
  await ensurePalette(guild, store)
  for (const role of roles.values()) role.permissions.bitfield = P.Administrator
  await assert.rejects(assignJoinColor(member, store), /repurposed/)
  guild.members.fetch = async () => ({ ...member, pending: true })
  await assignJoinColor(member, store)
  assert.equal(held.size, 0)
})

test('a manual pick wins on either side of a queued join', async (t) => {
  const { member, guild, channel, store, held } = fixture(t)
  const { joinColor, reactionAdd, setupPicker } = clubHandlers(store, clubId)
  await setupPicker(guild, channel.id)
  const pick = () =>
    reactionAdd(
      {
        message: { guild, channelId: channel.id, id: '1' },
        emoji: { name: '🚀' },
        users: { remove: async () => {} },
      },
      { id: member.id },
    )
  await Promise.all([joinColor(member), pick()])
  assert.deepEqual([...held.keys()], [store.data.roles.orange])
  held.clear()
  await Promise.all([pick(), joinColor(member)])
  assert.deepEqual([...held.keys()], [store.data.roles.orange])
})

test('publishing roles provisions once, survives restart and repairs deleted roles by ID', async (t) => {
  const { dir, guild, store, channel, sent, roles } = fixture(t)
  roles.set('admin', { name: colorRoleName(palette[0]) })
  const draft = preview('roles:123:', templates.roles)
  assert.equal(draft.components[0].toJSON().components[0].disabled, true)
  assert.equal(roles.size, 1)
  await publish(channel, 'roles', '', templates.roles, store, '555')
  const select = sent[0].components[0].toJSON().components[0]
  assert.equal(select.disabled, false)
  assert.equal(select.options.length, palette.length + 1)
  assert.notEqual(store.data.roles.red, 'admin')
  const reopened = openStore(dir)
  await ensurePalette(guild, reopened)
  assert.equal(roles.size, palette.length + 1)
  const old = reopened.data.roles.red
  roles.delete(old)
  // Simulate a new snowflake.
  roles.set('staff', { name: 'Staff' })
  await ensurePalette(guild, reopened)
  assert.notEqual(reopened.data.roles.red, old)
})

test('first install seeds the legend once, and rapid picks and reset clear only the member tap', async (t) => {
  const { guild, store, held, channel, sent, reactions, dir } = fixture(t)
  const { setupPicker } = clubHandlers(store, clubId)
  await setupPicker(guild)
  await setupPicker({ ...guild, id: 'other' }, channel.id)
  assert.equal(sent.length, 0)
  await setupPicker(guild, channel.id)
  const { reactionAdd, setupPicker: restart } = clubHandlers(openStore(dir), clubId)
  await restart(guild, channel.id)
  assert.equal(sent.length, 1)
  assert.deepEqual(sent[0].allowedMentions.parse, [])
  assert.deepEqual(reactions, [...palette.map((entry) => entry.emoji), '↩️'])
  const select = sent[0].components[0].toJSON().components[0]
  const rows = sent[0].embeds[0].fields[0].value.split('\n')
  for (const [i, { key, emoji }] of palette.entries()) {
    assert.equal(select.options[i].emoji.name, emoji)
    assert.ok(rows[i].includes(`<@&${store.data.roles[key]}>`))
  }
  assert.match(rows.at(-1), /↩️.*Reset/)

  const removed = []
  const message = { id: '1', guild, channelId: channel.id, partial: true }
  const tap = (name) =>
    reactionAdd(
      {
        message,
        emoji: { name },
        users: { remove: async (id) => removed.push([name, id]) },
      },
      { id: 'person' },
    )
  held.set('team', { colors: { primaryColor: 0 } })
  await Promise.all([tap('🚀'), tap('🔄')])
  assert.deepEqual([...held.keys()], ['team', store.data.roles.blue])
  await tap('↩')
  assert.deepEqual([...held.keys()], ['team'])
  assert.deepEqual(removed, [
    ['🚀', 'person'],
    ['🔄', 'person'],
    ['↩', 'person'],
  ])
})

test('only recognized taps on a saved live picker can change roles or remove reactions', async (t) => {
  const { guild, store, channel, held, roles } = fixture(t)
  const { setupPicker, reactionAdd } = clubHandlers(store, clubId)
  await setupPicker(guild, channel.id)
  const removed = []
  const reaction = {
    message: { id: '1', guild, channelId: channel.id },
    emoji: { name: '🚀' },
    users: { remove: async (id) => removed.push(id) },
  }
  const user = { id: 'person' }
  await reactionAdd(reaction, { ...user, bot: true })
  await reactionAdd({ ...reaction, emoji: { name: '🚀', id: 'custom' } }, user)
  await reactionAdd({ ...reaction, emoji: { name: '🎲' } }, user)
  for (const change of [{ id: 'old' }, { channelId: 'other' }, { guild: { id: 'else' } }]) {
    await reactionAdd({ ...reaction, message: { ...reaction.message, ...change } }, user)
  }
  store.update({ testRoom: { channelId: channel.id } })
  await reactionAdd(reaction, user)
  assert.deepEqual(removed, [])
  assert.equal(held.size, 0)
  store.update({ testRoom: null })
  roles.get(store.data.roles.orange).permissions.bitfield = P.Administrator
  await assert.rejects(onColorReaction(reaction, user, store, clubId), /repurposed/)
  assert.equal(held.size, 0)
  assert.deepEqual(removed, [user.id])
})

test('picker checks access before creating roles and a failed seed can be repaired in place', async (t) => {
  const { guild, store, channel, sent, roles, reactions } = fixture(t)
  const { setupPicker } = clubHandlers(store, clubId)
  channel.permissionsFor = () => ({ has: (permission) => permission !== P.ManageMessages })
  await assert.rejects(setupPicker(guild, channel.id), /Manage Messages/)
  channel.permissionsFor = () => ({ has: (p) => ![p].flat().includes(P.AddReactions) })
  await assert.rejects(setupPicker(guild, channel.id), /Add Reactions/)
  assert.equal(roles.size, 0)
  assert.equal(sent.length, 0)
  channel.permissionsFor = () => ({ has: () => true })
  const send = channel.send
  channel.send = async (payload) => ({
    ...(await send(payload)),
    react: async () => {
      throw Error('rate limited')
    },
  })
  await assert.rejects(setupPicker(guild, channel.id), /rate limited/)
  channel.messages = { edit: async (id) => ({ id, react: (emoji) => reactions.push(emoji) }) }
  await publish(channel, 'roles', store.data.posts['roles:123'].id, templates.roles, store, '2')
  assert.equal(sent.length, 1)
  assert.equal(roles.size, palette.length)
  assert.equal(reactions.length, palette.length + 1)
})

test('color switches and reset leave unrelated roles alone, including during a failed switch', async (t) => {
  const { guild, store, held, member } = fixture(t)
  await ensurePalette(guild, store)
  held.set('team', { colors: { primaryColor: 0 } })
  await setColor(guild, member.id, 'pink', store)
  const { pink, blue } = store.data.roles
  const remove = member.roles.remove
  member.roles.remove = async (id) => {
    if (id === pink) throw Error('role locked')
    return remove(id)
  }
  await assert.rejects(setColor(guild, member.id, 'blue', store), /role locked/)
  assert.deepEqual([...held.keys()], ['team', pink])
  member.roles.remove = remove
  await setColor(guild, member.id, 'blue', store)
  assert.deepEqual([...held.keys()], ['team', blue])
  await setColor(guild, member.id, 'reset', store)
  assert.deepEqual([...held.keys()], ['team'])
})

test('reject forged choices and roles with permissions, overrides or a higher position', async (t) => {
  const { guild, store, channel, held, roles } = fixture(t)
  await ensurePalette(guild, store)
  const role = roles.get(store.data.roles.green)
  const apply = (key) => setColor(guild, 'person', key, store)
  await assert.rejects(apply('constructor'), /Pick a color/)
  role.permissions.bitfield = P.Administrator
  await assert.rejects(apply('green'), /repurposed/)
  role.permissions.bitfield = 0n
  role.editable = false
  await assert.rejects(apply('green'), /Manage Roles/)
  role.editable = true
  channel.permissionOverwrites = { cache: new Set([role.id]) }
  await assert.rejects(apply('green'), /repurposed/)
  assert.equal(held.size, 0)
})

test('staff can only paint editable roles below them with valid solid colors', async (t) => {
  const { member } = fixture(t)
  let paint
  const role = {
    id: 'team',
    editable: true,
    setColors: (options) => {
      paint = options
    },
  }
  member.roles.highest = { comparePositionTo: () => -1 }
  await assert.rejects(paintRole(member, role, '#ffffff'), /position/)
  member.roles.highest.comparePositionTo = () => 1
  await assert.rejects(paintRole(member, role, 'oops'), /hex/)
  await assert.rejects(paintRole(member, role, '#000000'), /reserves/)
  await paintRole(member, role, '#ABCDEF')
  assert.deepEqual(paint, { primaryColor: 0xabcdef, secondaryColor: null, tertiaryColor: null })
})

test('rules update in place and only a confirmed deletion triggers a replacement', async (t) => {
  const { channel, sent, store, dir } = fixture(t)
  const post = (id) => publish(channel, 'rules', id, templates.rules, store, '666')
  await post('')
  assert.deepEqual(sent[0].allowedMentions.parse, [])
  await assert.rejects(post(''), /out of date/)
  channel.messages = { edit: async (id) => ({ id, url: 'edited' }) }
  assert.equal(await post('1'), 'edited')
  channel.messages.edit = async () => {
    throw Error('permissions')
  }
  await assert.rejects(post('1'), /permissions/)
  assert.equal(sent.length, 1)
  channel.messages.edit = async () => {
    throw { code: RESTJSONErrorCodes.UnknownMessage }
  }
  await post('1')
  assert.equal(openStore(dir).data.posts['rules:123'].id, '2')
  const message = { ...sent[1], author: { id: 'bot' } }
  assert.equal(postKind(message, 'bot'), 'rules')
  assert.equal(postKind(message, 'other'), undefined)
})

test('announcements are separate, editable and never stored as managed posts', async (t) => {
  const { channel, store, sent } = fixture(t)
  const draft = { title: 'Meetup', description: '@everyone Bring a duck' }
  await publish(channel, 'announce', '', draft, store, '1')
  await publish(channel, 'announce', '', draft, store, '2')
  assert.equal(sent.length, 2)
  assert.equal(sent[1].enforceNonce, true)
  assert.deepEqual(store.data.posts, {})
  channel.messages = { edit: async (id) => ({ url: 'edited/' + id }) }
  assert.equal(await publish(channel, 'announce', '1', draft, store, '3'), 'edited/1')
})

test('restrict admin actions at registration and again on button clicks', async (t) => {
  const { store, sent } = fixture(t)
  assert.equal(
    commands.find((c) => c.name === 'club').default_member_permissions,
    String(P.ManageGuild),
  )
  let reply
  await clubHandlers(store, clubId).interaction({
    guildId: clubId,
    inCachedGuild: () => true,
    isChatInputCommand: () => false,
    isStringSelectMenu: () => false,
    memberPermissions: { has: () => false },
    customId: 'publish:rules:123:',
    reply: (payload) => {
      reply = payload
    },
  })
  assert.match(reply.content, /Manage Server/)
  assert.equal(sent.length, 0)
})

test('test room replays specific intros and buttons without touching live settings', async (t) => {
  const { store, guild, member, channel, sent, reactions, roles, dir } = fixture(t)
  store.update({ welcomeChannel: 'live', lastWelcome: 9 })
  const { interaction: handle } = clubHandlers(store, clubId)
  const send = async (command, { target, number, button, channelId = channel.id } = {}) => {
    let response
    await handle({
      guild,
      member,
      channelId,
      guildId: guild.id,
      memberPermissions: member.permissions,
      inCachedGuild: () => true,
      isChatInputCommand: () => !button,
      isStringSelectMenu: () => false,
      isMessageContextMenuCommand: () => false,
      isButton: () => !!button,
      customId: button,
      commandName: button ? undefined : 'club',
      options: { getSubcommand: () => command, getChannel: () => target, getInteger: () => number },
      deferReply() {},
      deferUpdate() {},
      reply: (payload) => {
        response = payload.content
      },
      editReply: (payload) => {
        response = payload.content
      },
    })
    return response
  }
  assert.match(await send('intro'), /Set up/)
  await send('test', { target: channel })
  assert.equal(sent[0].embeds[0].title, 'HalluciNate  ·  Test room')
  const buttons = sent[0].components[0].toJSON().components.map((c) => c.custom_id)
  assert.deepEqual(buttons, ['try:intro', 'try:rules', 'try:roles', 'try:announce'])
  assert.match(await send('test'), /Open the test guide/)
  assert.equal(openStore(dir).data.testRoom.channelId, channel.id)
  assert.match(await send('intro', { number: welcomes.length }), /Sent intro/)
  assert.equal(sent[1].embeds[0].description, welcomes.at(-1).replace('{user}', '<@person>'))
  for (const button of buttons) await send(null, { button })
  assert.equal(sent[2].embeds[0].description, welcomes[0].replace('{user}', '<@person>'))
  assert.equal(reactions.length, 6)
  assert.equal(sent[4].components[0].toJSON().components[0].disabled, true)
  assert.equal(postKind({ ...sent[5], author: { id: 'bot' } }, 'bot'), undefined)
  assert.match(await send('intro', { channelId: 'live' }), /Run tests in/)
  assert.match(await send('welcome', { target: channel }), /separate/)
  assert.match(await send('pause'), /different channel/)
  assert.match(await send('paint'), /different channel/)
  await assert.rejects(publish(channel, 'roles', '', templates.roles, store, '1234'), /test room/)
  assert.equal(sent.length, 6)
  assert.equal(store.data.welcomeChannel, 'live')
  assert.equal(store.data.lastWelcome, 9)
  assert.equal(roles.size, 0)
  assert.deepEqual(store.data.posts, {})
})

test('an old test draft cannot publish after the test room moves', async (t) => {
  const { store, member, channel, sent } = fixture(t)
  const { installGuide, runSample } = await import('../testing.js')
  const draft = { title: 'Rehearsal', description: 'Test announcement' }
  const buttons = preview('announce:123:', draft, {}, true).components[0].toJSON().components
  assert.equal(buttons[0].custom_id, 'sample:announce:123:')
  await installGuide(channel, store)
  await runSample(channel, member, store, 'announce', { draft })
  assert.equal(sent.at(-1).embeds[0].title, draft.title)
  await installGuide({ ...channel, id: '456' }, store)
  await assert.rejects(runSample(channel, member, store, 'announce', { draft }), /Run tests in/)
  assert.equal(sent.length, 3)
})
