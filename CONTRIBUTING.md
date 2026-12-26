# Contributing to HalluciNate

Ideas, bug fixes and new welcome jokes are welcome. Anyone can submit a pull request.

1. Fork the repository and make a branch from `main`. Keep each PR focused on one change.
2. Use Node 22.9+ and pnpm 10.14.0. Run `pnpm install --frozen-lockfile` and `pnpm test`. The tests run without Discord credentials.
3. Add a test for a behavior change. Tests run the bot on a fake Discord with [discordjs-test-kit](https://discordjs-test-kit.pages.dev/testing-guide/) and act as members: run a command, click a button, read the reply. If a command changes, update the README and the in-Discord guide.
4. Open a pull request against `main`. Describe what changed, what you tested and any new Discord permissions or stored data. A maintainer reviews changes before merging.

## House rules

- Be kind and give specific feedback. Keep jokes about the situation and give newcomers a friendly landing.
- For a new intro, add one short line to `welcomes` in `content.js` with exactly one `{user}`. Skip mass mentions, ads and private details.
- Use a separate Discord app and server for manual tests. Keep tokens, private messages, screenshots with real member details and `.data/` out of issues and PRs.
- If you discover a security issue, contact the maintainers privately before sharing technical details.
