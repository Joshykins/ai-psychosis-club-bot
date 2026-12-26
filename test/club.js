import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PermissionsBitField, Routes } from 'discord.js'
import { createDiscord } from 'discordjs-test-kit'
import { onTestFinished } from 'vitest'
import { createBot, permissions } from '../bot.js'
import { templates } from '../content.js'
import { openStore } from '../store.js'

// The post editor's second field, by the label staff see.
export const body = 'Body · Supports Discord Markdown'

// The club's server on a fake Discord. Roles made before startBot sit below the bot's own.
export async function openClub() {
  const dir = mkdtempSync(join(tmpdir(), 'hallucinate-'))
  onTestFinished(() => rmSync(dir, { force: true, recursive: true }))
  // The bot handles a click as soon as it has posted the button, so don't wait before one.
  const discord = await createDiscord({ quietTimeMs: 0 })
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
    // Everything the bot asked Discord to do.
    requests,
    // The settings file as the next restart would read it.
    store: () => openStore(dir),
    async rolesOf(member) {
      const { roles } = await guild().members.fetch({ user: member.id, force: true })
      return roles.cache.filter((role) => role.id !== server.id).map((role) => role.name)
    },
    // The channel's posts as the bot sent them, with the settings a posted message doesn't show.
    sent: (channel) =>
      requests
        .filter(({ path }) => path === Routes.channelMessages(channel.id))
        .map((request) => request.body),
  }
}

// The same server with the color picker up. Alice was there first, so she has no color yet.
export async function openPicker() {
  const club = await openClub()
  const { discord, server, general, startBot } = club
  const team = discord.role(server, 'Team')
  const alice = discord.member(server, 'Alice', { roles: [team] })
  await startBot({ colorChannelId: general.id })
  const picker = await discord.waitForMessage(general, templates.roles.title)
  return { ...club, team, alice, picker }
}
