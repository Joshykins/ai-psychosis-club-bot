import assert from 'node:assert/strict'
import { Events, MessageFlags, PermissionFlagsBits as P, Routes } from 'discord.js'
import { respond } from 'discordjs-test-kit'
import { test, vi } from 'vitest'
import { colorRoleName, palette, templates, welcomes } from '../content.js'
import { pickWelcome } from '../welcome.js'
import { body, openClub, openPicker } from './club.js'

const memberRole = '/guilds/:guild/members/:member/roles/:role'

test('welcomes use the avatar, three distinct reactions and never repeat after restart', async () => {
  const { discord, server, owner, general, startBot, guild, posts } = await openClub()
  const elsewhere = discord.guild('Elsewhere')
  const welcome = discord.textChannel(server, 'welcome')
  const errors = vi.spyOn(console, 'error')
  await startBot()
  discord.member(server, 'Early')
  await discord.waitForIdle()
  await owner.runCommand(general, 'club welcome', { channel: welcome })
  discord.member(server, 'Robot', { bot: true })
  discord.member(elsewhere, 'Stranger')
  await discord.waitForIdle()
  assert.deepEqual(posts(welcome), [])
  assert.equal(errors.mock.calls.length, 0)
  const alice = discord.member(server, 'Alice')
  await discord.waitForIdle()
  const avatar = guild().members.cache.get(alice.id).displayAvatarURL({ size: 128 })
  await startBot()
  discord.member(server, 'Bob')
  await discord.waitForIdle()
  const [first, second] = posts(welcome)
  const line = (post) => post.embeds[0].description.replace(/<@\d+>/, '{user}')
  assert.notEqual(line(first), line(second))
  assert.ok(first.embeds[0].description.includes(`<@${alice.id}>`))
  assert.equal(first.embeds[0].thumbnail.url, avatar)
  const reactions = first.reactions.map((reaction) => reaction.emoji.name)
  assert.equal(reactions[0], '👋')
  assert.equal(new Set(reactions).size, 3)
  for (const [index, text] of welcomes.entries()) {
    assert.equal(text.split('{user}').length, 2)
    assert.notEqual(pickWelcome(index), index)
  }
})

test('a human join gets one random cosmetic role even with welcomes paused', async () => {
  const { discord, server, general, startBot, guild, rolesOf, posts } = await openClub()
  const elsewhere = discord.guild('Elsewhere')
  const staff = discord.role(server, 'Staff')
  const errors = vi.spyOn(console, 'error')
  await startBot()
  const alice = discord.member(server, 'Alice', { roles: [staff] })
  await discord.waitForIdle()
  const roles = guild().roles.cache.map((role) => role.name)
  assert.deepEqual(roles, ['@everyone', 'Staff', 'bot'])
  await startBot({ colorChannelId: general.id })
  const picker = await discord.waitForMessage(general, templates.roles.title)
  const colors = [
    '🚫 Refused',
    '🚀 Game Changer',
    '💡 Absolutely!',
    '✅ Noted',
    '🤖 As an AI',
    '🔄 Regenerate',
    '🧠 Thinking…',
    '✨ Certainly!',
  ]
  assert.deepEqual(
    guild().roles.cache.map((role) => role.name),
    [...roles, ...colors],
  )
  // The fake Discord has no membership screening, so send those events by hand.
  const member = await guild().members.fetch(alice.id)
  const pending = Object.assign(Object.create(member), { pending: true })
  member.client.emit(Events.GuildMemberAdd, pending)
  const robot = discord.member(server, 'Robot', { bot: true })
  discord.member(elsewhere, 'Stranger')
  await discord.waitForIdle()
  assert.deepEqual(await rolesOf(alice), ['Staff'])
  assert.deepEqual(await rolesOf(robot), [])
  member.client.emit(Events.GuildMemberUpdate, pending, member)
  member.client.emit(Events.GuildMemberAdd, member)
  await discord.waitForIdle()
  const held = await rolesOf(alice)
  assert.equal(held.length, 2)
  assert.ok(colors.includes(held[1]))
  assert.deepEqual(posts(general), [picker])
  await alice.select(picker, 'Pink · Certainly!')
  member.client.emit(Events.GuildMemberAdd, member)
  await discord.waitForIdle()
  assert.deepEqual(await rolesOf(alice), ['Staff', '✨ Certainly!'])
  await alice.select(picker, 'Reset')
  await startBot()
  await discord.waitForIdle()
  assert.deepEqual(await rolesOf(alice), ['Staff'])
  assert.equal(errors.mock.calls.length, 0)
})

test('join colors recheck membership and never assign a repurposed role', async () => {
  const { discord, server, guild, rolesOf, store } = await openPicker()
  const bob = discord.member(server, 'Bob')
  // The fake Discord has no membership screening, so answer as if Bob were still in it.
  const user = { id: bob.id, username: 'Bob' }
  const recover = discord.answerWith(
    'GET',
    '/guilds/:guild/members/:member',
    respond.json({ user, roles: [], pending: true }),
  )
  await discord.waitForIdle()
  recover()
  assert.deepEqual(await rolesOf(bob), [])
  for (const id of Object.values(store().data.roles)) {
    await guild().roles.edit(id, { permissions: P.SendMessages })
  }
  const carol = discord.member(server, 'Carol')
  await discord.waitForIdle()
  assert.deepEqual(await rolesOf(carol), [])
})

test('a manual pick wins on either side of a queued join', async () => {
  const { discord, server, alice, picker, guild, rolesOf } = await openPicker()
  const slow = respond.rateLimited({ retryAfter: 0.5 })
  const pick = (member) => member.select(picker, 'Orange · Game Changer')
  // Bob picks while his random color is still on its way.
  let recover = discord.answerWith('PUT', memberRole, slow)
  const bob = discord.member(server, 'Bob')
  await discord.waitForIdle()
  recover()
  await pick(bob)
  assert.deepEqual(await rolesOf(bob), ['🚀 Game Changer'])
  // Alice's join arrives while her pick is still on its way.
  const member = await guild().members.fetch(alice.id)
  recover = discord.answerWith('PUT', memberRole, slow)
  const picked = pick(alice)
  await discord.waitForIdle()
  member.client.emit(Events.GuildMemberAdd, member)
  recover()
  await picked
  await discord.waitForIdle()
  assert.deepEqual(await rolesOf(alice), ['Team', '🚀 Game Changer'])
})

test('publishing roles provisions once, survives restart and repairs deleted roles by ID', async () => {
  const { discord, server, owner, general, startBot, guild, store } = await openClub()
  const admin = discord.role(server, colorRoleName(palette[0]))
  await startBot()
  const draft = await owner.runCommand(general, 'club roles')
  assert.equal(draft.components[0].components[0].disabled, true)
  const before = guild().roles.cache.size
  await owner.click(draft, 'Publish')
  const picker = await discord.waitForMessage(general, templates.roles.title)
  const [select] = picker.components[0].components
  assert.equal(select.disabled, false)
  assert.equal(select.options.length, palette.length + 1)
  const old = store().data.roles.red
  assert.notEqual(old, admin.id)
  await startBot()
  await owner.click(await owner.runCommand(general, 'club roles'), 'Save changes')
  assert.equal(guild().roles.cache.size, before + palette.length)
  await guild().roles.delete(old)
  await owner.click(await owner.runCommand(general, 'club roles'), 'Save changes')
  assert.notEqual(store().data.roles.red, old)
  assert.equal(guild().roles.cache.size, before + palette.length)
})

test('the picker sends a silent color embed and dropdown without reaction permissions', async () => {
  const { discord, general, startBot, posts, requests, store } = await openClub()
  const lobby = discord.textChannel(discord.guild('Elsewhere'), 'lobby')
  await startBot()
  await discord.waitForIdle()
  assert.deepEqual(posts(general), [])
  for (const permission of [P.SendMessages, P.EmbedLinks]) {
    discord.deny(general, 'bot', permission)
    await startBot({ colorChannelId: general.id })
    await discord.waitForIdle()
    assert.deepEqual(posts(general), [])
    assert.deepEqual(store().data.roles, {})
    discord.allow(general, 'bot', permission)
  }
  discord.deny(general, 'bot', P.AddReactions)
  await startBot({ colorChannelId: general.id })
  const picker = await discord.waitForMessage(general, templates.roles.title)
  const errors = vi.spyOn(console, 'error')
  await startBot({ colorChannelId: general.id })
  await discord.waitForIdle()
  assert.equal(errors.mock.calls.length, 0)
  assert.deepEqual(posts(general), [picker])
  assert.deepEqual(posts(lobby), [])
  const sent = requests.filter(({ path }) => path === Routes.channelMessages(general.id))
  assert.deepEqual(sent.at(-1).body.allowed_mentions.parse, [])
  assert.equal(picker.content, '')
  assert.equal(picker.embeds.length, 1)
  const [embed] = picker.embeds
  assert.equal(embed.title, 'What color is your name today?')
  assert.match(embed.description, /dropdown.*Reset/)
  assert.doesNotMatch(JSON.stringify(embed), /react/i)
  assert.equal(embed.fields[0].name, 'Name colors')
  const rows = embed.fields[0].value.split('\n')
  assert.equal(rows.length, palette.length + 1)
  for (const [index, { key }] of palette.entries()) {
    assert.ok(rows[index].endsWith(`<@&${store().data.roles[key]}>`))
  }
  assert.match(rows.at(-1), /↩️.*Reset/)
  assert.equal(picker.reactions, undefined)
  assert.equal(picker.components.length, 1)
  const [menu] = picker.components[0].components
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

test('staff can preview the palette before setup and restore the embed on an existing selector', async () => {
  const { discord, owner, general, startBot, guild, posts, store } = await openClub()
  await startBot()
  const preview = await owner.runCommand(general, 'club roles')
  assert.equal(preview.flags, MessageFlags.Ephemeral)
  assert.match(preview.embeds[0].fields[0].value, /🚀 Game Changer/)
  assert.doesNotMatch(preview.embeds[0].fields[0].value, /<@&/)
  assert.equal(preview.components[0].components[0].disabled, true)
  assert.deepEqual(
    preview.components[1].components.map((button) => button.label),
    ['Publish', 'Discard'],
  )
  assert.deepEqual(store().data.roles, {})
  await owner.click(preview, 'Publish')
  assert.match(preview.content, /View post/)
  const picker = await discord.waitForMessage(general, templates.roles.title)
  assert.deepEqual(store().data.posts[`roles:${general.id}`], { id: picker.id })
  const { embeds } = structuredClone(picker)
  await guild().channels.cache.get(general.id).messages.edit(picker.id, { embeds: [] })
  const refresh = await owner.runMessageCommand(general, 'Edit club post', picker)
  await owner.click(refresh, 'Save changes')
  assert.deepEqual(picker.embeds, embeds)
  assert.equal(picker.components[0].components[0].disabled, false)
  assert.equal(picker.reactions, undefined)
  assert.deepEqual(posts(general), [picker])
})

test('private feedback confirms selection, higher roles, repeated choices, reset and failure', async () => {
  const { owner, general, team, alice, picker, guild, rolesOf, posts, store } = await openPicker()
  const pick = async (label) => {
    const reply = await alice.select(picker, label)
    assert.equal(reply.flags, MessageFlags.Ephemeral)
    return reply
  }
  const { orange } = store().data.roles
  const chosen = await pick('Orange · Game Changer')
  assert.match(chosen.embeds[0].description, /🚀.*Orange · Game Changer.*Selected/)
  assert.doesNotMatch(chosen.embeds[0].description, /higher role/)
  assert.equal(chosen.embeds[0].color, guild().roles.cache.get(orange).colors.primaryColor)
  assert.match((await pick('Orange · Game Changer')).embeds[0].description, /Already selected/)
  assert.deepEqual(await rolesOf(alice), ['Team', '🚀 Game Changer'])
  await guild().roles.edit(team.id, { colors: { primaryColor: 1 } })
  assert.match((await pick('Pink · Certainly!')).embeds[0].description, /higher role/)
  assert.deepEqual(await rolesOf(alice), ['Team', '✨ Certainly!'])
  assert.match((await pick('Reset')).content, /removed/)
  assert.match((await pick('Reset')).content, /already reset/)
  await guild().roles.edit(orange, { permissions: P.SendMessages })
  assert.match((await pick('Orange · Game Changer')).content, /repurposed/)
  assert.deepEqual(posts(general), [picker])
  await owner.runCommand(general, 'club test', { channel: general })
  assert.match((await pick('Red · Refused')).content, /sample/)
  assert.deepEqual(await rolesOf(alice), ['Team'])
})

test('color switches and reset leave unrelated roles alone, including during a failed switch', async () => {
  const { discord, alice, picker, rolesOf, store } = await openPicker()
  await alice.select(picker, 'Pink · Certainly!')
  const recover = discord.answerWith(
    'DELETE',
    memberRole.replace(':role', store().data.roles.pink),
    respond.missingPermissions(),
  )
  const failed = await alice.select(picker, 'Blue · Regenerate')
  assert.match(failed.content, /denied access/)
  assert.deepEqual(await rolesOf(alice), ['Team', '✨ Certainly!'])
  recover()
  await alice.select(picker, 'Blue · Regenerate')
  assert.deepEqual(await rolesOf(alice), ['Team', '🔄 Regenerate'])
  await alice.select(picker, 'Reset')
  assert.deepEqual(await rolesOf(alice), ['Team'])
})

test('reject forged choices and roles with permissions, overrides or a higher position', async () => {
  const { discord, server, general, alice, picker, guild, rolesOf, store } = await openPicker()
  const green = guild().roles.cache.get(store().data.roles.green)
  const pick = async (menu = picker) => (await alice.select(menu, 'Green · Noted')).content
  const forged = structuredClone(picker)
  const option = forged.components[0].components[0].options.find((o) => o.value === 'green')
  option.value = 'constructor'
  assert.match(await pick(forged), /Pick a color/)
  await green.setPermissions(P.SendMessages)
  assert.match(await pick(), /repurposed/)
  await green.setPermissions([])
  // Discord wouldn't let the bot raise a role above its own, so answer as if an admin had.
  const roles = await guild().client.rest.get(Routes.guildRoles(server.id))
  roles.find((role) => role.id === green.id).position = roles.length
  const recover = discord.answerWith('GET', '/guilds/:guild/roles', respond.json(roles))
  assert.match(await pick(), /Manage Roles/)
  recover()
  discord.allow(general, green, P.SendMessages)
  assert.match(await pick(), /repurposed/)
  assert.deepEqual(await rolesOf(alice), ['Team'])
})

test('staff can only paint editable roles below them with valid solid colors', async () => {
  const { discord, server, general, startBot, guild } = await openClub()
  const team = discord.role(server, 'Team')
  const permissions = P.ManageGuild | P.ManageRoles
  const manager = discord.member(server, 'Manager', { permissions })
  const admins = discord.role(server, 'Admins')
  await startBot()
  const gradient = { primaryColor: 0x112233, secondaryColor: 0x445566 }
  await guild().roles.edit(team.id, { colors: gradient })
  const paint = (role, hex) => manager.runCommand(general, 'club paint', { role, hex })
  assert.match((await paint(admins, '#ffffff')).content, /position/)
  assert.match((await paint(team, 'oops')).content, /hex/)
  assert.match((await paint(team, '#000000')).content, /reserves/)
  await paint(team, '#ABCDEF')
  const { colors } = await guild().roles.fetch(team.id, { force: true })
  assert.deepEqual(colors, { primaryColor: 0xabcdef, secondaryColor: null, tertiaryColor: null })
})

test('rules update in place and only a confirmed deletion triggers a replacement', async () => {
  const { discord, server, owner, general, startBot, guild, posts, requests, store } =
    await openClub()
  await startBot()
  const open = (text) => owner.runCommand(general, 'club rules', {}, { [body]: text })
  const outdated = await open('Outdated')
  await owner.click(await open('Be kind.'), 'Publish')
  const rules = await discord.waitForMessage(general, 'Be kind.')
  const sent = requests.find(({ path }) => path === Routes.channelMessages(general.id))
  assert.deepEqual(sent.body.allowed_mentions.parse, [])
  await owner.click(outdated, 'Publish')
  await discord.waitForMessage(general, 'out of date')
  await owner.click(await open('Be nice.'), 'Save changes')
  assert.equal(rules.embeds[0].description, 'Be nice.')
  const recover = discord.answerWith(
    'PATCH',
    '/channels/:channel/messages/:message',
    respond.missingPermissions(),
  )
  const preview = await open('Be patient.')
  await owner.click(preview, 'Save changes')
  await discord.waitForMessage(general, 'denied access')
  assert.match(preview.content, /Private preview/)
  assert.deepEqual(posts(general), [rules])
  recover()
  await guild().channels.cache.get(general.id).messages.delete(rules.id)
  await owner.click(await open('Be back.'), 'Save changes')
  const replacement = await discord.waitForMessage(general, 'Be back.')
  assert.deepEqual(posts(general), [replacement])
  assert.equal(store().data.posts[`rules:${general.id}`].id, replacement.id)
  const edit = await owner.runMessageCommand(general, 'Edit club post', replacement, {})
  assert.match(edit.content, /Update in/)
  const copy = discord.member(server, 'Copycat', { bot: true }).post(general, { content: 'Rules' })
  copy.embeds = replacement.embeds // The fake Discord only takes text and files from others.
  const refused = await owner.runMessageCommand(general, 'Edit club post', copy)
  assert.match(refused.content, /post by me/)
})

test('announcements are separate, editable and never stored as managed posts', async () => {
  const { owner, general, startBot, posts, requests, store } = await openClub()
  await startBot()
  const form = { Title: 'Meetup', [body]: '@everyone Bring a duck' }
  for (let i = 0; i < 2; i++) {
    await owner.click(await owner.runCommand(general, 'club announce', {}, form), 'Publish')
  }
  const [first, second, ...more] = posts(general)
  assert.deepEqual(more, [])
  const sent = requests.filter(({ path }) => path === Routes.channelMessages(general.id))
  assert.equal(sent[1].body.enforce_nonce, true)
  assert.deepEqual(store().data.posts, {})
  const moved = { Title: 'Meetup moved' }
  const edit = await owner.runMessageCommand(general, 'Edit club post', first, moved)
  await owner.click(edit, 'Save changes')
  assert.equal(first.embeds[0].title, 'Meetup moved')
  assert.deepEqual(posts(general), [first, second])
})

test('restrict admin actions at registration and again on button clicks', async () => {
  const { discord, server, general, startBot, guild, posts } = await openClub()
  const manager = discord.member(server, 'Manager', { permissions: P.ManageGuild })
  const alice = discord.member(server, 'Alice')
  await startBot()
  const rules = (member) => member.runCommand(general, 'club rules', {}, {})
  await assert.rejects(rules(alice), /needs permissions ManageGuild/)
  const preview = await rules(manager)
  await guild().members.cache.get(manager.id).roles.set([])
  await manager.click(preview, 'Publish')
  await discord.waitForMessage(general, 'Manage Server')
  assert.deepEqual(posts(general), [])
})

test('test room replays specific intros and buttons without touching live settings', async () => {
  const { discord, server, owner, general, startBot, posts, store } = await openClub()
  const live = discord.textChannel(server, 'welcome')
  const room = discord.textChannel(server, 'bot-test')
  const team = discord.role(server, 'Team')
  store().update({ welcomeChannel: live.id, lastWelcome: 9 })
  await startBot()
  const send = async (command, options, channel = room) =>
    (await owner.runCommand(channel, command, options)).content
  assert.match(await send('club intro'), /Set up/)
  const draft = await owner.runCommand(room, 'club roles')
  await send('club test', { channel: room })
  const guide = await discord.waitForMessage(room, 'HalluciNate  ·  Test room')
  const buttons = guide.components[0].components.map((button) => button.label)
  assert.deepEqual(buttons, ['Next intro', 'Rules', 'Color picker', 'Announcement'])
  assert.match(await send('club test'), /Open the test guide/)
  assert.equal(store().data.testRoom.channelId, room.id)
  assert.match(await send('club intro', { number: welcomes.length }), /Sent intro/)
  for (const button of buttons) await owner.click(guide, button)
  await discord.waitForIdle()
  const [, last, next, , picker, announcement] = posts(room)
  const mention = `<@${owner.id}>`
  assert.equal(last.embeds[0].description, welcomes.at(-1).replace('{user}', mention))
  assert.equal(next.embeds[0].description, welcomes[0].replace('{user}', mention))
  assert.equal(last.reactions.length + next.reactions.length, 6)
  assert.equal(picker.embeds[0].title, templates.roles.title)
  assert.match(picker.embeds[0].footer.text, /Test$/)
  assert.equal(picker.components[0].components[0].disabled, true)
  const edit = await owner.runMessageCommand(room, 'Edit club post', announcement)
  assert.match(edit.content, /post by me/)
  // The answer is the same where the bot can't post.
  discord.deny(live, 'bot', P.SendMessages)
  assert.match(await send('club intro', {}, live), /Run tests in/)
  assert.match(await send('club welcome', { channel: room }), /separate/)
  assert.match(await send('club pause'), /different channel/)
  assert.match(await send('club paint', { role: team, hex: '#A68AFF' }), /different channel/)
  await owner.click(draft, 'Publish')
  await discord.waitForMessage(room, 'This is now a test room')
  assert.equal(posts(room).length, 6)
  const { data } = store()
  assert.equal(data.welcomeChannel, live.id)
  assert.equal(data.lastWelcome, 9)
  assert.deepEqual(data.roles, {})
  assert.deepEqual(data.posts, {})
})

test('an old test draft cannot publish after the test room moves', async () => {
  const { discord, server, owner, general, startBot, posts } = await openClub()
  const room = discord.textChannel(server, 'bot-test')
  await startBot()
  await owner.runCommand(general, 'club test', { channel: room })
  const form = { Title: 'Rehearsal', [body]: 'Test announcement' }
  const draft = await owner.runCommand(room, 'club announce', {}, form)
  const old = await owner.runCommand(room, 'club announce', {}, form)
  await owner.click(draft, 'Send test')
  assert.equal(posts(room).at(-1).embeds[0].title, form.Title)
  await owner.runCommand(general, 'club test', { channel: general })
  await owner.click(old, 'Send test')
  await discord.waitForMessage(room, 'Run tests in')
  assert.equal(posts(room).length, 2)
})
