// Not .js: the Dockerfile copies every root .js file into the image.
export default {
  test: {
    restoreMocks: true,
    silent: 'passed-only',
    testTimeout: 30_000, // The default 5 seconds is too short on a busy machine.
  },
}
