import { randomInt } from 'node:crypto'
import { ActionRowBuilder, PermissionFlagsBits, StringSelectMenuBuilder } from 'discord.js'
import { colorChoices, colorRoleName, palette } from './content.js'
import { UserError } from './errors.js'

const missing = 'The palette needs setting up. Ask a server manager to publish **/club roles**.'

function colorName(key) {
  return key[0].toUpperCase() + key.slice(1)
}

function optionLabel({ key, name }) {
  if (key === 'reset') return name
  return `${colorName(key)} · ${name}`
}

export function colorLegend(ids) {
  return colorChoices
    .map((entry) => {
      if (entry.key === 'reset') return `${entry.emoji}  **${entry.name}**`
      // Before the first publish, previews have no Discord role IDs yet.
      const id = ids?.[entry.key]
      const role = id ? `<@&${id}>` : colorRoleName(entry)
      return `**${colorName(entry.key)}** · ${role}`
    })
    .join('\n')
}

export function colorMenu(ids, disabled = false) {
  if (!disabled && !palette.every(({ key }) => ids?.[key])) throw new UserError(missing)
  const select = new StringSelectMenuBuilder()
    .setCustomId('color')
    .setPlaceholder('Choose a name color')
    .setDisabled(disabled)
    .addOptions(
      colorChoices.map((entry) => ({
        label: optionLabel(entry),
        value: entry.key,
        emoji: entry.emoji,
        description: entry.description,
      })),
    )
  return new ActionRowBuilder().addComponents(select)
}

function checkRole(guild, role, entry) {
  if (!role) throw new UserError(missing)
  const overrides = guild.channels.cache.some((c) => c.permissionOverwrites?.cache.has(role.id))
  if (
    role.name !== colorRoleName(entry) ||
    role.permissions.bitfield !== 0n ||
    overrides ||
    role.managed
  ) {
    throw new UserError(
      `**${entry.name}** was repurposed. Ask a manager to check its name, permissions and channel overrides.`,
    )
  }
  if (!role.editable) {
    throw new UserError('I need Manage Roles and a bot role above all eight colors.')
  }
}

// Only ever manage IDs returned by our own create calls, even if another
// role has exactly the same name. Save each creation so a retry can resume.
export async function ensurePalette(guild, store) {
  if (!guild.members.me.permissions.has(PermissionFlagsBits.ManageRoles)) {
    throw new UserError('Give me Manage Roles before publishing the color picker.')
  }
  const roles = await guild.roles.fetch()
  for (const entry of palette) {
    const existing = roles.get(store.data.roles[entry.key])
    if (existing) {
      checkRole(guild, existing, entry)
      continue
    }
    const role = await guild.roles.create({
      name: colorRoleName(entry),
      colors: { primaryColor: entry.color },
      permissions: [],
      mentionable: false,
      hoist: false,
      reason: 'AI Psychosis Club name colors',
    })
    store.update({ roles: { ...store.data.roles, [entry.key]: role.id } })
  }
}

export async function assignJoinColor(member, store) {
  const ids = store.data.roles
  if (!palette.every(({ key }) => ids[key])) return

  // A picker interaction may have finished while the join waited in the queue.
  const current = await member.guild.members.fetch({ user: member.id, force: true })
  if (
    current.user.bot ||
    current.pending ||
    palette.some(({ key }) => current.roles.cache.has(ids[key]))
  )
    return

  const choice = palette[randomInt(palette.length)]
  const roles = await member.guild.roles.fetch()
  const role = roles.get(ids[choice.key])
  checkRole(member.guild, role, choice)
  await current.roles.add(role.id, 'Random club color on join')
}

export async function setColor(guild, userId, key, store) {
  const choice = palette.find((entry) => entry.key === key)
  if (!choice && key !== 'reset') throw new UserError('Pick a color from **/color**.')
  const ids = store.data.roles
  if (choice && !ids[key]) throw new UserError(missing)

  const [member, roles] = await Promise.all([
    guild.members.fetch({ user: userId, force: true }),
    guild.roles.fetch(),
  ])
  const old = palette.filter((entry) => entry !== choice && member.roles.cache.has(ids[entry.key]))
  const next = choice && roles.get(ids[key])
  if (choice) checkRole(guild, next, choice)
  for (const entry of old) checkRole(guild, roles.get(ids[entry.key]), entry)

  // Single-role endpoints preserve unrelated roles, even during a mod edit.
  const adding = next && !member.roles.cache.has(next.id)
  if (adding) await member.roles.add(next.id, 'Picked a club color')
  try {
    for (const entry of old) {
      await member.roles.remove(ids[entry.key], 'Changed club color')
    }
  } catch (error) {
    if (adding) await member.roles.remove(next.id, 'Undo incomplete color change')
    throw error
  }
  if (!next) {
    return {
      content: old.length
        ? '↩️ Your club color was removed.'
        : '↩️ Your club color is already reset.',
    }
  }
  const hidden = member.roles.cache.some(
    (role) =>
      role.colors.primaryColor &&
      !Object.values(ids).includes(role.id) &&
      role.comparePositionTo(next) > 0,
  )
  const status = adding ? 'Selected' : 'Already selected'
  const description =
    `${choice.emoji} **${optionLabel(choice)}** · ${status}` +
    (hidden ? '\nA higher role sets your visible name color.' : '')
  return { embeds: [{ color: next.colors.primaryColor, description }] }
}

// Staff can recolor an existing role without making it self-assignable.
export async function paintRole(member, role, hex) {
  if (!/^#?[\da-f]{6}$/i.test(hex)) throw new UserError('Use a six-digit hex color like #A68AFF.')
  if (
    !member.permissions.has(PermissionFlagsBits.ManageRoles) ||
    !role.editable ||
    role.id === member.guild.id ||
    (member.id !== member.guild.ownerId && member.roles.highest.comparePositionTo(role) <= 0)
  ) {
    throw new UserError('We both need Manage Roles and a position above that role.')
  }
  const primaryColor = Number.parseInt(hex.replace('#', ''), 16)
  if (!primaryColor) throw new UserError('Discord reserves #000000 for no color. Try #010101.')
  await role.setColors(
    { primaryColor, secondaryColor: null, tertiaryColor: null },
    `Club color change by ${member.id}`,
  )
  return { embeds: [{ color: primaryColor, description: `Painted <@&${role.id}> **${hex}**.` }] }
}
