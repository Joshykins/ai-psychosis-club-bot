import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Collection, MessageFlags, PermissionFlagsBits as P, RESTJSONErrorCodes } from 'discord.js'
import { colorRoleName, palette, templates, welcomes } from '../content.js'
import { assignJoinColor, ensurePalette, paintRole, setColor } from '../colors.js'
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

function selectColor(handlers, member, channel, key) {
  let response
  return handlers
    .interaction({
      guild: member.guild,
      guildId: member.guild.id,
      user: { id: member.id },
      channelId: channel.id,
      customId: 'color',
      values: [key],
      inCachedGuild: () => true,
      isChatInputCommand: () => false,
      isStringSelectMenu: () => true,
      isButton: () => false,
      deferReply(options) {
        assert.equal(options.flags, MessageFlags.Ephemeral)
        this.deferred = true
      },
      editReply(payload) {
        assert.ok(this.deferred)
        response = payload
      },
      reply(payload) {
        assert.equal(payload.flags, MessageFlags.Ephemeral)
        response = payload
      },
    })
    .then(() => response)
}

test('a manual pick wins on either side of a queued join', async (t) => {
  const { member, guild, channel, store, held } = fixture(t)
  const handlers = clubHandlers(store, clubId)
  await handlers.setupPicker(guild, channel.id)
  const pick = () => selectColor(handlers, member, channel, 'orange')
  await Promise.all([handlers.joinColor(member), pick()])
  assert.deepEqual([...held.keys()], [store.data.roles.orange])
  held.clear()
  await Promise.all([pick(), handlers.joinColor(member)])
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

test('the picker sends a silent color embed and dropdown without reaction permissions', async (t) => {
  const { guild, store, channel, sent, reactions, dir } = fixture(t)
  const { setupPicker } = clubHandlers(store, clubId)
  await setupPicker(guild)
  await setupPicker({ ...guild, id: 'other' }, channel.id)
  assert.equal(sent.length, 0)
  channel.permissionsFor = () => ({ has: (p) => ![p].flat().includes(P.SendMessages) })
  await assert.rejects(setupPicker(guild, channel.id), /Send Messages/)
  channel.permissionsFor = () => ({ has: (p) => ![p].flat().includes(P.EmbedLinks) })
  await assert.rejects(setupPicker(guild, channel.id), /Embed Links/)
  assert.deepEqual(store.data.roles, {})
  channel.permissionsFor = () => ({
    has: (p) =>
      [p]
        .flat()
        .every((bit) =>
          [P.ViewChannel, P.SendMessages, P.EmbedLinks, P.ReadMessageHistory].includes(bit),
        ),
  })
  await setupPicker(guild, channel.id)
  await clubHandlers(openStore(dir), clubId).setupPicker(guild, channel.id)
  assert.equal(sent.length, 1)
  assert.deepEqual(sent[0].allowedMentions.parse, [])
  assert.equal(sent[0].content, undefined)
  assert.equal(sent[0].embeds.length, 1)
  const [embed] = sent[0].embeds
  assert.equal(embed.title, 'What color is your name today?')
  assert.match(embed.description, /dropdown.*Reset/)
  assert.doesNotMatch(JSON.stringify(embed), /react/i)
  assert.equal(embed.fields[0].name, 'Name colors')
  const rows = embed.fields[0].value.split('\n')
  assert.equal(rows.length, palette.length + 1)
  for (const [index, { key }] of palette.entries()) {
    assert.ok(rows[index].endsWith(`<@&${store.data.roles[key]}>`))
  }
  assert.match(rows.at(-1), /↩️.*Reset/)
  assert.deepEqual(reactions, [])
  assert.equal(sent[0].components.length, 1)
  const [menu] = sent[0].components[0].toJSON().components
  assert.equal(menu.custom_id, 'color')
  assert.equal(menu.disabled, false)
  assert.deepEqual(
    menu.options.map((o) => o.label),
    [
      'Red · Refused',
      'Orange · Game Changer',
      'Yellow · Absolutely!',
      'Green · Noted',
      'Cyan · As an AI',
      'Blue · Regenerate',
      'Purple · Thinking…',
      'Pink · Certainly!',
      'Reset',
    ],
  )
  assert.deepEqual(
    menu.options.map((o) => o.emoji.name),
    [...palette.map((p) => p.emoji), '↩️'],
  )
  assert.deepEqual(
    menu.options.map((o) => o.value),
    [...palette.map((p) => p.key), 'reset'],
  )
})

test('staff can preview the palette before setup and restore the embed on an existing selector', async (t) => {
  const { guild, channel, member, store, roles, sent, reactions } = fixture(t)
  const { interaction } = clubHandlers(store, clubId)
  let reply
  const command = {
    guild,
    member,
    guildId: guild.id,
    channelId: channel.id,
    commandName: 'club',
    options: { getSubcommand: () => 'roles', getChannel: () => channel },
    inCachedGuild: () => true,
    isChatInputCommand: () => true,
    isStringSelectMenu: () => false,
    isMessageContextMenuCommand: () => false,
    isButton: () => false,
    isModalSubmit: () => false,
    memberPermissions: member.permissions,
    reply: (payload) => {
      reply = payload
    },
  }
  await interaction(command)
  assert.equal(reply.flags, MessageFlags.Ephemeral)
  assert.match(reply.embeds[0].fields[0].value, /🚀 Game Changer/)
  assert.doesNotMatch(reply.embeds[0].fields[0].value, /<@&/)
  assert.equal(reply.components[0].toJSON().components[0].disabled, true)
  const buttons = reply.components[1].toJSON().components
  assert.deepEqual(
    buttons.map((button) => button.label),
    ['Publish', 'Discard'],
  )
  assert.equal(roles.size, 0)
  const click = {
    ...command,
    isChatInputCommand: () => false,
    isButton: () => true,
    customId: buttons[0].custom_id,
    message: { id: 'draft', embeds: reply.embeds },
    deferUpdate() {},
    editReply: (payload) => {
      reply = payload
    },
  }
  await interaction(click)
  assert.match(reply.content, /View post/)
  assert.equal(sent.length, 1)
  assert.deepEqual(store.data.posts['roles:123'], { id: '1' })
  const message = {
    id: '1',
    channelId: channel.id,
    author: { id: 'bot' },
    embeds: [],
    components: [{ components: [{ customId: 'color', disabled: false }] }],
  }
  await interaction({
    ...command,
    isChatInputCommand: () => false,
    isMessageContextMenuCommand: () => true,
    client: { user: { id: 'bot' } },
    targetMessage: message,
  })
  const refresh = reply.components[1].toJSON().components[0]
  assert.equal(refresh.custom_id, 'publish:roles:123:1')
  let edit
  channel.messages = {
    edit: async (id, payload) => {
      edit = payload
      return { id, url: 'edited' }
    },
  }
  await interaction({ ...click, customId: refresh.custom_id })
  assert.equal(edit.embeds.length, 1)
  assert.deepEqual(edit.embeds, sent[0].embeds)
  assert.equal(edit.components[0].toJSON().components[0].disabled, false)
  assert.equal(sent.length, 1)
  assert.deepEqual(reactions, [])
})

test('private feedback confirms selection, higher roles, repeated choices, reset and failure', async (t) => {
  const { guild, member, store, roles, held, channel, sent } = fixture(t)
  const handlers = clubHandlers(store, clubId)
  await handlers.setupPicker(guild, channel.id)
  const pick = (key) => selectColor(handlers, member, channel, key)
  const chosen = await pick('orange')
  assert.match(chosen.embeds[0].description, /🚀.*Orange · Game Changer.*Selected/)
  assert.equal(chosen.embeds[0].color, roles.get(store.data.roles.orange).colors.primaryColor)
  assert.match((await pick('orange')).embeds[0].description, /Already selected/)
  held.set('staff', { id: 'staff', colors: { primaryColor: 1 }, comparePositionTo: () => 1 })
  assert.match((await pick('pink')).embeds[0].description, /higher role/)
  assert.deepEqual([...held.keys()], ['staff', store.data.roles.pink])
  assert.match((await pick('reset')).content, /removed/)
  assert.match((await pick('reset')).content, /already reset/)
  roles.get(store.data.roles.orange).permissions.bitfield = P.Administrator
  assert.match((await pick('orange')).content, /repurposed/)
  store.update({ testRoom: { channelId: channel.id } })
  assert.match((await pick('red')).content, /sample/)
  assert.deepEqual([...held.keys()], ['staff'])
  assert.equal(sent.length, 1)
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
  assert.equal(sent[4].embeds[0].title, templates.roles.title)
  assert.match(sent[4].embeds[0].footer.text, /Test$/)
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
