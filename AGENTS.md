# Working on web-fps-engine

- The framework holds only reusable infrastructure that a shipped game uses. Echo Lab (`example/echolab`) is the reference game. Do not add gameplay- or theme-specific features to `src/`. Put them in the game.
- Before you claim a module is used or unused, check with `git grep` across `example/`, `cli/` and `scripts/`.
- Performance: after a change, run the quick check (`npm run perf` in `example/echolab/template`, about 5 s of measurement). It reports slow frames, jank, switch stalls and leaks. Run the long benchmark (`scripts/performance.mjs`, Android `scripts/android-benchmark.mjs`) only when comparing two versions for a final number. Do not run it in an optimization loop.
- Verify: `npm run typecheck` and `npm test` in the root, and `npm test` and `npm run build` in `example/echolab/template`.
