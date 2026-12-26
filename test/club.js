import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MessageFlags, PermissionsBitField } from 'discord.js'
import { createDiscord, respond } from 'discordjs-test-kit'
import { onTestFinished, vi } from 'vitest'
import { createBot, permissions } from '../bot.js'
import { templates } from '../content.js'
import { openStore } from '../store.js'

// The post editor's second field, by the label staff see.
export const body = 'Body · Supports Discord Markdown'

// The club's server on a fake Discord. Roles made before startBot sit below the bot's own.
export async function openClub() {
  const dir = mkdtempSync(join(tmpdir(), 'hallucinate-'))
  onTestFinished(() => {
    vi.restoreAllMocks()
    rmSync(dir, { force: true, recursive: true })
  })
  // The bot handles a click as soon as it has posted the button, so don't wait long before one.
  const discord = await createDiscord({ quietTimeMs: 20 })
  // The fake Discord can't set an app icon yet. discord.js takes the app's ID from the answer.
  const id = Buffer.from(discord.token.split('.')[0], 'base64').toString()
  discord.answerWith('PATCH', '/applications/@me', respond.json({ id }))
  const server = discord.guild('AI Psychosis Club')
  const requests = []
  let client

  // Runs the bot with the permissions its invite asks for. Call it again to restart the worker.
  async function startBot(options) {
    const invite = client ? {} : { permissions: PermissionsBitField.resolve(permissions) }
    await client?.destroy()
    client = createBot(openStore(dir), server.id, {
      ...options,
      clientOptions: discord.clientOptions,
    })
    client.rest.on('response', ({ method, path, data }) => {
      requests.push({ method, path, body: data.body && JSON.parse(JSON.stringify(data.body)) })
    })
    await discord.start(client, invite)
  }

  // The server as the bot sees it. Tests also change it through here, as an admin would.
  const guild = () => client.guilds.cache.get(server.id)

  return {
    discord,
    server,
    owner: discord.owner(server),
    general: discord.textChannel(server, 'general'),
    startBot,
    guild,
    // What the bot asked Discord to do, for what the fake one ignores or members can't see.
    requests,
    // The settings file as the next restart would read it.
    store: () => openStore(dir),
    async rolesOf(member) {
      const { roles } = await guild().members.fetch({ user: member.id, force: true })
      return roles.cache.filter((role) => role.id !== server.id).map((role) => role.name)
    },
    // What everyone in the channel sees, without the bot's private replies.
    posts: (channel) =>
      discord.messages(channel).filter((message) => !(message.flags & MessageFlags.Ephemeral)),
  }
}

// The same server with the color picker up. Alice was there first, so she has no color yet.
export async function openPicker() {
  const club = await openClub()
  const { discord, server, general, startBot } = club
  const team = discord.role(server, 'Team')
  const alice = discord.member(server, 'Alice', { roles: [team] })
  // A thread has no permission overrides, and the color checks read them on every channel.
  alice.postInForum(discord.forum(server, 'projects'), { title: 'My website', content: 'Hi' })
  await startBot({ colorChannelId: general.id })
  const picker = await discord.waitForMessage(general, templates.roles.title)
  return { ...club, team, alice, picker }
}
