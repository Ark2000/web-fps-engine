/**
 * `wfe` — web-fps-engine CLI.
 *
 *   wfe build [--test] [--fast] [--config f] [--out f] [--report f.json]
 *   wfe subset [--in font --out file --text … --text-file f --axes wght=540 --format woff2]
 *   wfe pack [--force] [--only props|surfaces|art]
 *   wfe serve [dir|file] [--port 8080] [--isolate]
 *   wfe qa bench [target] [--scenes f] [--rig gpu|swiftshader] [--frames 600] [--out f]
 *   wfe qa compare base.json new.json [--budgets f]
 *   wfe qa offline [file] [--wait 8] [--ready expr]
 *   wfe qa contextloss [target] [--ready expr] [--max-resume-ms 2000] [--max-diff 0.01]
 */
import { CliError, log, parseArgs } from './util'

const HELP = `wfe — web-fps-engine CLI

Usage:
  wfe build [--test] [--fast]        bundle + embed assets into one offline HTML file
  wfe android --id com.example.game [--in game.html] [--out game.apk] [--runtime webview|chrome]
  wfe subset                         subset configured fonts (or --in/--out for one file)
  wfe pack [--force]                 pack GLB/WebP sources from the config "pack" block
  wfe serve [dir|file] [--port N]    static server for test builds
  wfe qa bench [target]              frame-time / draw / heap benchmark (Playwright)
  wfe qa compare base.json new.json  fail on budget regressions
  wfe qa offline [file]              sandboxed srcdoc offline test
  wfe qa contextloss [target]        WEBGL_lose_context recovery test

Common flags: --config wfe.config.mjs, --browser <chrome path>, --rig gpu|swiftshader, --headful
`

export async function main(argv: string[]): Promise<number> {
  const args = parseArgs(argv)
  const cmd = args._.shift()
  try {
    switch (cmd) {
      case 'build': {
        const { runBuild } = await import('./build')
        await runBuild(args)
        break
      }
      case 'android': {
        await (await import('./android')).runAndroid(args)
        break
      }
      case 'subset': {
        const { runSubset } = await import('./subset')
        await runSubset(args)
        break
      }
      case 'pack': {
        const { runPack } = await import('./pack')
        await runPack(args)
        break
      }
      case 'serve': {
        const { runServe } = await import('./serve')
        await runServe(args)
        break
      }
      case 'qa': {
        const sub = args._.shift()
        switch (sub) {
          case 'bench':
            await (await import('./qa/bench')).runBench(args)
            break
          case 'compare':
            await (await import('./qa/compare')).runCompare(args)
            break
          case 'offline':
            await (await import('./qa/offline')).runOffline(args)
            break
          case 'contextloss':
            await (await import('./qa/contextloss')).runContextLoss(args)
            break
          default:
            log(`unknown qa command "${sub ?? ''}" (bench | compare | offline | contextloss)`)
            return 2
        }
        break
      }
      case undefined:
      case 'help':
      case '--help':
      case '-h':
        log(HELP)
        return cmd === undefined ? 2 : 0
      case 'version':
      case '--version':
        log('web-fps-engine 0.1.0')
        return 0
      default:
        if (args.flags.help || args.flags.h) {
          log(HELP)
          return 0
        }
        log(`unknown command "${cmd}"\n\n${HELP}`)
        return 2
    }
    return 0
  } catch (err) {
    if (err instanceof CliError) process.stderr.write(`\x1b[31merror\x1b[0m ${err.message}\n`)
    else process.stderr.write(`\x1b[31merror\x1b[0m ${(err as Error)?.stack ?? String(err)}\n`)
    return 1
  }
}

// This module is the CLI entry (dist/cli/index.js). Set WFE_CLI_NO_RUN=1 to import `main` without running it.
if (process.env.WFE_CLI_NO_RUN !== '1') {
  void main(process.argv.slice(2)).then((code) => {
    // `serve` never resolves; everything else exits with its status.
    process.exitCode = code
  })
}
