import { welcomes } from './content.js'

export function pickWelcome(last) {
  const skip = last >= 0 && last < welcomes.length && Number.isInteger(last)
  const index = Math.floor(Math.random() * (welcomes.length - Number(skip)))
  return skip && index >= last ? index + 1 : index
}

export function welcomeCard(member, index) {
  return {
    embeds: [
      {
        color: 0xa68aff,
        description: welcomes[index].replace('{user}', `<@${member.id}>`),
        thumbnail: { url: member.displayAvatarURL({ size: 128 }) },
      },
    ],
    allowedMentions: { parse: [] },
  }
}

export async function onJoin(member, store, clubId) {
  const { welcomeChannel, lastWelcome } = store.data
  if (member.guild.id !== clubId || member.user.bot || !welcomeChannel) return
  const channel = member.guild.channels.cache.get(welcomeChannel)
  if (!channel) throw new Error('Welcome channel missing. Run /club welcome again.')

  const index = pickWelcome(lastWelcome)
  store.update({ lastWelcome: index })
  await sendWelcome(channel, member, index)
}

export async function sendWelcome(channel, member, index) {
  const message = await channel.send(welcomeCard(member, index))
  const pool = ['🪐', '🛸', '👽', '🤖', '🫠', '✨', '🦆', '🚀']
  await message.react('👋')
  for (let i = 0; i < 2; i++) {
    const [emoji] = pool.splice(Math.floor(Math.random() * pool.length), 1)
    await message.react(emoji)
  }
}
