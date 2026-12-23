import {
  ApplicationCommandType,
  ChannelType,
  ContextMenuCommandBuilder,
  MessageFlags,
  PermissionFlagsBits as P,
  SlashCommandBuilder,
} from 'discord.js'
import { templates, welcomes } from './content.js'
import { assignJoinColor, colorMenu, paintRole, setColor } from './colors.js'
import { editor, installPicker, postKind, preview, publish } from './posts.js'
import { pickWelcome, welcomeCard } from './welcome.js'
import { explain, logError, UserError } from './errors.js'
import { installGuide, requireTestRoom, runSample } from './testing.js'

const channelTypes = [ChannelType.GuildText, ChannelType.GuildAnnouncement]
function channelOption(option) {
  return option
    .setName('channel')
    .setDescription('Where to post (defaults to this channel)')
    .addChannelTypes(...channelTypes)
}

const club = new SlashCommandBuilder()
  .setName('club')
  .setDescription('Manage AI Psychosis Club')
  .setDefaultMemberPermissions(P.ManageGuild)
for (const [kind, description] of [
  ['rules', 'Write or update the rules'],
  ['roles', 'Publish or refresh the name color dropdown'],
  ['announce', 'Draft an announcement'],
]) {
  club.addSubcommand((cmd) =>
    cmd.setName(kind).setDescription(description).addChannelOption(channelOption),
  )
}
club
  .addSubcommand((cmd) =>
    cmd
      .setName('test')
      .setDescription('Find the test guide or set up a test channel')
      .addChannelOption((o) =>
        o
          .setName('channel')
          .setDescription('Post the command guide in this test channel')
          .addChannelTypes(ChannelType.GuildText),
      ),
  )
  .addSubcommand((cmd) =>
    cmd
      .setName('intro')
      .setDescription('Replay a join in the test channel')
      .addIntegerOption((o) =>
        o
          .setName('number')
          .setDescription('Choose an intro or leave blank for the next one')
          .setMinValue(1)
          .setMaxValue(welcomes.length),
      ),
  )
  .addSubcommand((cmd) =>
    cmd
      .setName('welcome')
      .setDescription('Preview a welcome or set the welcome channel')
      .addChannelOption((option) =>
        channelOption(option).setDescription('Enable welcomes here. Omit for a private sample.'),
      ),
  )
  .addSubcommand((cmd) => cmd.setName('pause').setDescription('Turn off automatic welcomes'))
  .addSubcommand((cmd) =>
    cmd
      .setName('paint')
      .setDescription('Set a role to a solid color (replaces gradients)')
      .addRoleOption((o) => o.setName('role').setDescription('Role to recolor').setRequired(true))
      .addStringOption((o) => o.setName('hex').setDescription('Example #A68AFF').setRequired(true)),
  )

export const commands = [
  new SlashCommandBuilder().setName('color').setDescription('Choose or reset your name color'),
  club,
  new ContextMenuCommandBuilder()
    .setType(ApplicationCommandType.Message)
    .setName('Edit club post')
    .setDefaultMemberPermissions(P.ManageGuild),
].map((command) => command.toJSON())

const ephemeral = { flags: MessageFlags.Ephemeral }

function destination(interaction, channelId, kind) {
  const { guild, member } = interaction
  const channel = guild.channels.cache.get(channelId)
  if (!channel || !channelTypes.includes(channel.type)) {
    throw new UserError('Choose a text or announcement channel.')
  }
  const send = [P.ViewChannel, P.SendMessages]
  if (!channel.permissionsFor(member).has(send))
    throw new UserError('You need post access in that channel.')
  const required = [...send, P.ReadMessageHistory]
  if (kind !== 'roles') required.push(P.EmbedLinks)
  if (kind === 'welcome' || kind === 'test') required.push(P.AddReactions)
  if (!channel.permissionsFor(guild.members.me).has(required)) {
    throw new UserError(
      'Check View Channel, Send Messages and Read Message History. Cards also need Embed Links. Welcomes and test guides need Add Reactions.',
    )
  }
  if (kind === 'roles' && !member.permissions.has(P.ManageRoles)) {
    throw new UserError('You need Manage Roles to publish the color picker.')
  }
  return channel
}

function handleStaffCommand(i, store) {
  function openPost(kind, channelId, messageId, draft) {
    const target = `${kind}:${channelId}:${messageId}`
    if (kind === 'roles') {
      const test = channelId === store.data.testRoom?.channelId
      return i.reply({ ...ephemeral, ...preview(target, undefined, store.data.roles, test) })
    }
    return i.showModal(editor(target, draft))
  }
  if (i.isMessageContextMenuCommand()) {
    const message = i.targetMessage
    const kind = postKind(message, i.client.user.id)
    if (!kind) throw new UserError('Choose a rules, roles or announcement post by me.')
    destination(i, message.channelId, kind)
    return openPost(kind, message.channelId, message.id, message.embeds[0])
  }
  const kind = i.options.getSubcommand()
  const channelId = i.options.getChannel('channel')?.id
  const testId = store.data.testRoom?.channelId
  if (i.channelId === testId && (kind === 'pause' || (channelId && channelId !== testId))) {
    throw new UserError('Use a different channel to make live changes.')
  }
  if (kind === 'pause') {
    store.update({ welcomeChannel: null })
    return i.reply({ ...ephemeral, content: 'Automatic welcomes are off.' })
  }
  if (kind === 'welcome') {
    if (channelId) {
      if (channelId === testId) throw new UserError('Choose a separate channel for live welcomes.')
      destination(i, channelId, kind)
      store.update({ welcomeChannel: channelId })
    }
    const current = store.data.welcomeChannel
    return i.reply({
      ...ephemeral,
      content: `**Private sample** · Welcomes ${current ? 'go to <#' + current + '>' : 'are off'}.`,
      ...welcomeCard(i.member, pickWelcome(store.data.lastWelcome)),
    })
  }
  const channel = destination(i, channelId ?? i.channelId, kind)
  const saved = channel.id === testId ? undefined : store.data.posts[kind + ':' + channel.id]
  return openPost(kind, channel.id, saved?.id ?? '', saved ?? templates[kind])
}

async function handle(i, store, queue, clubId) {
  if (i.guildId !== clubId || !i.inCachedGuild()) return
  const inTestRoom = i.channelId === store.data.testRoom?.channelId
  if (inTestRoom && (i.commandName === 'color' || i.customId === 'color')) {
    throw new UserError(
      'Use the Color picker sample here. Run **/color** elsewhere to change your name color.',
    )
  }
  if (i.isChatInputCommand() && i.commandName === 'color') {
    return i.reply({
      ...ephemeral,
      allowedMentions: { parse: [] },
      components: [colorMenu(store.data.roles)],
    })
  }
  if (i.isStringSelectMenu() && i.customId === 'color') {
    await i.deferReply(ephemeral)
    const confirmation = await queue(() => setColor(i.guild, i.user.id, i.values[0], store))
    return i.editReply(confirmation)
  }

  // Role/command overrides in Discord can change who sees a command. Check
  // the actor again on modal submissions and every preview button.
  if (!i.memberPermissions.has(P.ManageGuild))
    throw new UserError('You need Manage Server for this.')
  const command = i.isChatInputCommand() && i.options.getSubcommand()
  if (command === 'test') {
    const target = i.options.getChannel('channel')
    if (!target) {
      const room = store.data.testRoom
      const content = room
        ? `[Open the test guide](https://discord.com/channels/${clubId}/${room.channelId}/${room.guideId})`
        : 'Choose a private text channel with **/club test channel:#bot-test**.'
      return i.reply({ ...ephemeral, content })
    }
    const channel = destination(i, target.id, 'test')
    await i.deferReply(ephemeral)
    const url = await queue(() => installGuide(channel, store))
    return i.editReply({ content: `[Open the test guide](${url})` })
  }
  if (command === 'intro' || (i.isButton() && i.customId.startsWith('try:'))) {
    requireTestRoom(i.channelId, store)
    const channel = destination(i, i.channelId, 'test')
    const kind = command || i.customId.slice(4)
    const number = command ? i.options.getInteger('number') : undefined
    if (command) await i.deferReply(ephemeral)
    else await i.deferUpdate()
    const content = await queue(() => runSample(channel, i.member, store, kind, { number }))
    if (command) await i.editReply({ content })
    return
  }
  if (command === 'paint') {
    if (inTestRoom) throw new UserError('Use a different channel to recolor a live role.')
    await i.deferReply(ephemeral)
    const role = i.options.getRole('role', true)
    const hex = i.options.getString('hex', true)
    return i.editReply(await queue(() => paintRole(i.member, role, hex)))
  }
  if (i.isChatInputCommand() || i.isMessageContextMenuCommand()) return handleStaffCommand(i, store)
  const [action, ...parts] = i.customId.split(':')
  const [kind, channelId, messageId] = parts
  const target = parts.join(':')
  if (action === 'discard')
    return i.update({ content: 'Draft discarded.', embeds: [], components: [] })
  const channel = destination(i, channelId, kind)
  const isTest = channelId === store.data.testRoom?.channelId
  if (inTestRoom && !isTest) throw new UserError('Use a different channel to make live changes.')
  if (i.isModalSubmit() && action === 'preview') {
    const payload = preview(
      target,
      {
        title: i.fields.getTextInputValue('title').trim(),
        description: i.fields.getTextInputValue('description').trim(),
      },
      store.data.roles,
      isTest,
    )
    return i.isFromMessage() ? i.update(payload) : i.reply({ ...ephemeral, ...payload })
  }
  if (!i.isButton()) return
  const draft = i.message.embeds[0]
  if (action === 'edit') return i.showModal(editor(target, draft))
  if (action === 'sample') {
    await i.deferUpdate()
    const content = await queue(() => runSample(channel, i.member, store, kind, { draft }))
    return i.editReply({ content, embeds: [], components: [] })
  }
  if (action === 'publish') {
    await i.deferUpdate()
    const url = await queue(() => publish(channel, kind, messageId, draft, store, i.message.id))
    return i.editReply({ content: `[View post](${url})`, embeds: [], components: [] })
  }
}

export function clubHandlers(store, clubId) {
  // Join assignments and menu picks must see the previous role change.
  // Acknowledge interactions before waiting for Discord REST.
  let tail = Promise.resolve()
  function queue(task) {
    const result = tail.then(task)
    tail = result.catch(() => {})
    return result
  }
  async function interaction(i) {
    try {
      await handle(i, store, queue, clubId)
    } catch (error) {
      if (!(error instanceof UserError)) logError('Interaction failed', error)
      const content = explain(error)
      try {
        if (i.deferred && !i.isButton()) await i.editReply({ content })
        else if (i.deferred || i.replied) await i.followUp({ ...ephemeral, content })
        else await i.reply({ ...ephemeral, content })
      } catch (replyError) {
        logError('Could not deliver error reply', replyError)
      }
    }
  }

  function setupPicker(guild, channelId) {
    if (guild.id === clubId) return queue(() => installPicker(guild, channelId, store))
  }
  function joinColor(member) {
    if (member.guild.id !== clubId || member.user.bot || member.pending) return
    return queue(() => assignJoinColor(member, store)).catch((error) =>
      logError('Join color failed', error),
    )
  }
  return { interaction, setupPicker, joinColor }
}
