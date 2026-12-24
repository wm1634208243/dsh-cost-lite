#!/usr/bin/env node
/**
 * dsh-cost-lite-report — print the local DSH cost ledger from a terminal.
 *
 *   node bin/report.mjs --period today
 *   node bin/report.mjs --period 7d --json
 *   node bin/report.mjs --period total --session <session-id> --home ~/.dsh
 */
import { resolvePaths, readCalls, summarize } from '../lib/store.js'
import { formatSummary } from '../lib/format.js'

function usage() {
  console.log([
    'dsh-cost-lite-report — 本地 DSH 费用账本报表',
    '',
    '用法：node bin/report.mjs [选项]',
    '  -p, --period <today|7d|total>   统计周期（默认 today）',
    '  -s, --session <id>              只统计指定会话',
    '      --json                      输出 JSON',
    '      --home <dir>                指定 DSH_HOME（默认 $DSH_HOME 或 ~/.dsh）',
    '  -h, --help                      显示帮助',
  ].join('\n'))
}

const args = process.argv.slice(2)
let period = 'today'
let sessionId
let json = false
let home

for (let i = 0; i < args.length; i += 1) {
  const a = args[i]
  if (a === '-h' || a === '--help') { usage(); process.exit(0) }
  else if (a === '--json') json = true
  else if (a === '-p' || a === '--period') { period = args[++i] ?? period }
  else if (a === '-s' || a === '--session') { sessionId = args[++i] }
  else if (a === '--home') { home = args[++i] }
  else { console.error(`未知参数：${a}`); usage(); process.exit(2) }
}

const env = home ? { ...process.env, DSH_HOME: home } : process.env
const paths = resolvePaths(env)
const summary = summarize(readCalls(paths), { period, sessionId })
if (json) console.log(JSON.stringify(summary, null, 2))
else console.log(formatSummary(summary))
