import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  LabelBuilder,
  ModalBuilder,
  PermissionFlagsBits as P,
  TextInputBuilder,
  TextInputStyle,
  RESTJSONErrorCodes,
} from 'discord.js'
import { templates } from './content.js'
import { colorLegend, colorMenu, ensurePalette } from './colors.js'
import { UserError } from './errors.js'

function footer(kind) {
  return `AI Psychosis Club  •  ${templates[kind].label}`
}

export function postKind(message, botId) {
  if (message.author.id === botId && !message.webhookId) {
    const menu = message.components?.[0]?.components[0]
    if (menu?.customId === 'color' && !menu.disabled) return 'roles'
    return Object.keys(templates).find((kind) => message.embeds[0]?.footer?.text === footer(kind))
  }
}

export function editor(target, draft) {
  function field(id, label, style, max, placeholder) {
    const input = new TextInputBuilder()
      .setCustomId(id)
      .setStyle(style)
      .setRequired(true)
      .setMaxLength(max)
      .setPlaceholder(placeholder)
    if (draft[id]) input.setValue(draft[id])
    return new LabelBuilder().setLabel(label).setTextInputComponent(input)
  }
  return new ModalBuilder()
    .setCustomId('preview:' + target)
    .setTitle(templates[target.split(':')[0]].label)
    .addLabelComponents(
      field('title', 'Title', TextInputStyle.Short, 256, 'Give it a headline'),
      field(
        'description',
        'Body · Supports Discord Markdown',
        TextInputStyle.Paragraph,
        4000,
        'What’s happening?',
      ),
    )
}

function card(kind, draft, preview, ids) {
  const picker = kind === 'roles'
  const { title, description } = picker ? templates.roles : draft
  if (!title?.trim() || !description?.trim())
    throw new UserError('Fill in both the title and body.')
  const embed = { title, description, color: templates[kind].color, footer: { text: footer(kind) } }
  if (picker) embed.fields = [{ name: templates.roles.fieldName, value: colorLegend(ids) }]
  return {
    embeds: [embed],
    components: picker ? [colorMenu(ids, preview)] : [],
    allowedMentions: { parse: [] },
  }
}

export function sampleCard(kind, draft, ids) {
  const payload = card(kind, draft, true, ids)
  payload.embeds[0].footer.text += '  •  Test'
  return payload
}

export function preview(target, draft, ids, test = false) {
  const [kind, channelId, messageId] = target.split(':')
  const payload = card(kind, draft, true, ids)
  payload.content = `**Private preview** · ${messageId ? 'Update in' : 'Post to'} <#${channelId}>`
  if (test) payload.content += '\nTest only. No live posts or roles will change.'
  else if (kind === 'roles')
    payload.content += '\nPublishing sets up eight permission-free color roles.'
  function button(action, label, style) {
    return new ButtonBuilder()
      .setCustomId(action + ':' + target)
      .setLabel(label)
      .setStyle(style)
  }
  payload.components.push(
    new ActionRowBuilder().addComponents(
      test
        ? button('sample', 'Send test', ButtonStyle.Success)
        : button('publish', messageId ? 'Save changes' : 'Publish', ButtonStyle.Success),
      ...(kind === 'roles' ? [] : [button('edit', 'Edit', ButtonStyle.Secondary)]),
      button('discard', 'Discard', ButtonStyle.Danger),
    ),
  )
  return payload
}

// Optional first install on a worker. Leave staff edits and deletions alone.
export async function installPicker(guild, channelId, store) {
  if (!channelId || store.data.posts['roles:' + channelId]) return
  const channel = guild.channels.cache.get(channelId)
  if (channel?.type !== ChannelType.GuildText) {
    throw new UserError('Choose a text channel in this server for the color picker.')
  }
  return publish(channel, 'roles', '', templates.roles, store, channelId)
}

export async function publish(channel, kind, messageId, draft, store, nonce) {
  if (channel.id === store.data.testRoom?.channelId) {
    throw new UserError('This is now a test room. Reopen the editor to send a test.')
  }
  const managed = kind !== 'announce'
  const key = kind + ':' + channel.id
  const saved = store.data.posts[key]
  if (managed && (saved?.id ?? '') !== messageId) {
    throw new UserError(`This preview is out of date. Reopen **/club ${kind}**.`)
  }
  if (kind === 'roles') {
    if (
      !channel
        .permissionsFor(channel.guild.members.me)
        .has([P.ViewChannel, P.SendMessages, P.EmbedLinks, P.ReadMessageHistory])
    ) {
      throw new UserError(
        'Check my View Channel, Send Messages, Embed Links and Read Message History permissions.',
      )
    }
    await ensurePalette(channel.guild, store)
  }
  const payload = card(kind, draft, false, store.data.roles)
  let message
  if (messageId) {
    try {
      message = await channel.messages.edit(messageId, payload)
    } catch (error) {
      // Only recreate a managed post on a confirmed deletion.
      if (!managed || error.code !== RESTJSONErrorCodes.UnknownMessage) throw error
    }
  }
  message ??= await channel.send({ ...payload, nonce, enforceNonce: true })
  if (managed) {
    const post =
      kind === 'roles'
        ? { id: message.id }
        : { id: message.id, title: draft.title, description: draft.description }
    store.update({ posts: { ...store.data.posts, [key]: post } })
  }
  return message.url
}
