import { ActionRowBuilder, ButtonBuilder, ButtonStyle, RESTJSONErrorCodes } from 'discord.js'
import { templates, welcomes } from './content.js'
import { UserError } from './errors.js'
import { sampleCard } from './posts.js'
import { sendWelcome } from './welcome.js'

export function testGuide() {
  const controls = new ActionRowBuilder()
  for (const [kind, label] of [
    ['intro', 'Next intro'],
    ['rules', 'Rules'],
    ['roles', 'Color picker'],
    ['announce', 'Announcement'],
  ]) {
    controls.addComponents(
      new ButtonBuilder()
        .setCustomId('try:' + kind)
        .setLabel(label)
        .setStyle(kind === 'intro' ? ButtonStyle.Primary : ButtonStyle.Secondary),
    )
  }
  return {
    embeds: [
      {
        color: 0xa68aff,
        title: 'HalluciNate  ·  Test room',
        description: 'Try a sample below. Only people in this channel can see the results.',
        fields: [
          {
            name: 'Replay a join',
            value: `**/club intro** cycles through all ${welcomes.length} welcomes. Pick a specific one with **number**. You’ll see your avatar and the reactions a new member would get.`,
          },
          {
            name: 'Write your own test',
            value:
              '**/club rules** and **/club announce** open the editor. **/club roles** previews the color embed and dropdown. Use **Send test** to try your draft here. The test picker keeps real roles untouched.',
          },
          {
            name: 'Live commands · use outside this room',
            value:
              '**/club roles channel:#color-picker** publishes the picker. New members get a random color. Use the dropdown or **/color** to change or reset it. **/club paint** changes a role color. **/club welcome** sets the join channel and **/club pause** stops welcomes.',
          },
          { name: 'Find this guide', value: '**/club test** links back here.' },
        ],
      },
    ],
    components: [controls],
    allowedMentions: { parse: [] },
  }
}

export async function installGuide(channel, store) {
  if (channel.id === store.data.welcomeChannel) {
    throw new UserError('Choose a separate channel from the live welcomes.')
  }
  const existing = store.data.testRoom
  let message
  if (existing?.channelId === channel.id) {
    try {
      message = await channel.messages.edit(existing.guideId, testGuide())
    } catch (error) {
      if (error.code !== RESTJSONErrorCodes.UnknownMessage) throw error
    }
  }
  message ??= await channel.send(testGuide())
  store.update({ testRoom: { channelId: channel.id, guideId: message.id } })
  return message.url
}

export function requireTestRoom(channelId, store) {
  const room = store.data.testRoom
  if (!room) throw new UserError('Set up a test channel with **/club test channel:#bot-test**.')
  if (channelId !== room.channelId) throw new UserError(`Run tests in <#${room.channelId}>.`)
}

export async function runSample(channel, member, store, kind, { number, draft } = {}) {
  requireTestRoom(channel.id, store)
  if (kind === 'intro') {
    const index =
      number == null ? ((store.data.lastTestIntro ?? -1) + 1) % welcomes.length : number - 1
    await sendWelcome(channel, member, index)
    store.update({ lastTestIntro: index })
    return `Sent intro ${index + 1} of ${welcomes.length}.`
  }
  const sample =
    kind === 'announce'
      ? {
          title: 'Club show and tell',
          description:
            'Bring one thing you built and one screenshot of the part that went sideways.',
        }
      : templates[kind]
  await channel.send(sampleCard(kind, draft ?? sample, store.data.roles))
  return 'Test sent.'
}
