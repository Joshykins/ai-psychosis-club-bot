import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  LabelBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  RESTJSONErrorCodes,
} from 'discord.js'
import { palette, templates } from './content.js'
import { colorMenu, colorSamples, ensurePalette } from './colors.js'
import { UserError } from './errors.js'

function footer(kind) {
  return `AI Psychosis Club  •  ${templates[kind].label}`
}

export function postKind(message, botId) {
  if (message.author.id === botId && !message.webhookId) {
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

function card(kind, { title, description }, preview = false, ids) {
  if (!title?.trim() || !description?.trim())
    throw new UserError('Fill in both the title and body.')
  const embed = { title, description, color: templates[kind].color, footer: { text: footer(kind) } }
  if (kind === 'roles') {
    const samples = palette.every((entry) => ids?.[entry.key])
      ? colorSamples(ids)
      : palette.map((entry) => entry.emoji + ' ' + entry.name + ' (' + entry.key + ')').join('  ')
    embed.fields = [{ name: 'Name colors', value: samples }]
  }
  return {
    embeds: [embed],
    components: kind === 'roles' ? [colorMenu(preview)] : [],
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
      button('edit', 'Edit', ButtonStyle.Secondary),
      button('discard', 'Discard', ButtonStyle.Danger),
    ),
  )
  return payload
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
  if (kind === 'roles') await ensurePalette(channel.guild, store)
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
    const post = { id: message.id, title: draft.title, description: draft.description }
    store.update({ posts: { ...store.data.posts, [key]: post } })
  }
  return message.url
}
