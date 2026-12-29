# HalluciNate contributor instructions

- Work on a focused branch. Open a pull request to `main` and describe the behavior you changed.
- Use Node 22.9+ and pnpm 10.14.0. Run `pnpm install --frozen-lockfile` and `pnpm test` before submitting. Include a regression test for behavior changes.
- Keep tests offline. They run the bot on a fake Discord with synthetic members and channels. Read `node_modules/discordjs-test-kit/skills/discordjs-test-kit/SKILL.md` before writing one and start from `openClub` in `test/club.js`. Never put credentials, private conversations or server state in commits, logs or PRs.
- Keep interactions scoped to the configured guild. Check staff permissions on submissions and button clicks. Test-room controls must leave live posts, role assignments and join settings untouched.
- Only self-assign HalluciNate’s saved, permission-free color role IDs. Use single-role operations to preserve other roles. Keep mentions silent.
- Edit copy in `content.js`. Keep one `{user}` placeholder per welcome. Update the guide and README when commands change.
- Leave deployment and changes to the live server to maintainers.
