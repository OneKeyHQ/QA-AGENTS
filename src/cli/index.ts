import { existsSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Command } from 'commander';
import chalk from 'chalk';
import { ensureDir } from '../utils/file-utils.js';
import { TaskBoard } from '../core/task-board.js';
import { parseBDDFile } from '../converters/bdd-to-json.js';
import { logger } from '../core/logger.js';
import type { TaskBoard as TaskBoardData } from '../types/task.js';
import type { MailboxFile } from '../types/message.js';
import type { TestCaseFile } from '../types/testcase.js';

const PROJECT_ROOT = resolve(import.meta.dirname, '..', '..');
const SHARED_DIR = resolve(PROJECT_ROOT, 'shared');

const program = new Command();

program
  .name('onekey-agent-test')
  .description('Multi-agent UI automation testing CLI for OneKey wallet')
  .version('1.0.0');

// ─── init command ────────────────────────────────────────────────────────────

program
  .command('init')
  .description('Initialize or reset tasks, mailbox and test cases. Knowledge is managed separately.')
  .option('--force', 'Reset tasks, mailbox and test cases', false)
  .action((options: { force: boolean }) => {
    logger.info('Initializing shared state files...');

    ensureDir(SHARED_DIR);
    ensureDir(resolve(SHARED_DIR, 'results'));
    const tasksPath = resolve(SHARED_DIR, 'tasks.json');
    const mailboxPath = resolve(SHARED_DIR, 'mailbox.json');
    const knowledgePath = resolve(SHARED_DIR, 'knowledge.json');
    const testCasesPath = resolve(SHARED_DIR, 'test_cases.json');

    const tasksData: TaskBoardData = {
      version: '1.0.0',
      lastUpdated: new Date().toISOString(),
      tasks: [],
    };

    const mailboxData: MailboxFile = {
      version: '1.0.0',
      messages: [],
    };

    const testCasesData: TestCaseFile = {
      version: '1.0.0',
      lastUpdated: new Date().toISOString(),
      cases: [],
    };

    // A repeated init must not discard a queued design or a reviewed recording.
    for (const [file, data] of [[tasksPath, tasksData], [mailboxPath, mailboxData], [testCasesPath, testCasesData]] as const) {
      try {
        writeFileSync(file, JSON.stringify(data, null, 2) + '\n', { flag: options.force ? 'w' : 'wx' });
      } catch (error) {
        if (options.force || (error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
        logger.info(`  Already exists, unchanged: ${file}`);
      }
    }
    logger.success(options.force ? 'Tasks, mailbox and test cases reset (--force)' : 'Shared state files initialized');

    logger.info(`  Tasks:      ${tasksPath}`);
    logger.info(`  Mailbox:    ${mailboxPath}`);
    if (existsSync(knowledgePath)) {
      logger.info(`  Knowledge:  ${knowledgePath} (unchanged)`);
    } else {
      logger.warn('Missing shared/knowledge.json. Restore it from version control.');
    }
    logger.info(`  Test Cases: ${testCasesPath}`);
    logger.info(`  Results:    ${resolve(SHARED_DIR, 'results')}/`);
  });

// ─── run command ─────────────────────────────────────────────────────────────

program
  .command('run')
  .description('Parse a BDD scenario and create initial tasks')
  .requiredOption('--scenario <path>', 'Path to .feature file')
  .option('--platform <platform>', 'Target platform (web|android|ios|desktop|chrome-extension)', 'web')
  .action((options: { scenario: string; platform: string }) => {
    const scenarioPath = resolve(options.scenario);

    logger.info(`Parsing BDD scenario: ${scenarioPath}`);
    logger.info(`Target platform: ${options.platform}`);

    let scenarios;
    try {
      scenarios = parseBDDFile(scenarioPath);
    } catch (err) {
      logger.error(`Failed to parse scenario file: ${(err as Error).message}`);
      process.exit(1);
    }

    if (scenarios.length === 0) {
      logger.warn('No scenarios found in the feature file');
      process.exit(0);
    }

    logger.success(`Parsed ${scenarios.length} scenario(s) from feature: ${scenarios[0].feature}`);

    // Keep example values and step bodies in the source file, outside logs and shared tasks.
    const summaries = scenarios.map((s, index) => ({
      index,
      name: s.outlineName ?? s.scenario,
      tags: s.tags,
      stepCounts: { given: s.given.length, when: s.when.length, then: s.then.length },
    }));
    for (const { index, name, stepCounts } of summaries) {
      console.log(`  [${index}] ${name} (Given ${stepCounts.given}, When ${stepCounts.when}, Then ${stepCounts.then})`);
    }

    // Create initial design task on the task board
    const board = new TaskBoard();
    const task = board.createTask({
      title: `Design test cases for: ${scenarios[0].feature}`,
      description: `Read docs/qa/rules/testing-practices.md and the rules for each module in the scenarios. Use parseBDDFile(scenarioPath)[index] to read each expanded BDD scenario for ${options.platform}.`,
      type: 'design',
      priority: 'high',
      input: {
        scenarioPath,
        platform: options.platform,
        scenarioCount: scenarios.length,
        scenarios: summaries,
      },
    });

    console.log('');
    logger.success(`Created initial task: ${task.id}`);
    logger.info(`Task type: ${task.type} | Priority: ${task.priority} | Status: ${task.status}`);

    console.log('');
    console.log(chalk.bold.white('  Next steps:'));
    console.log(chalk.gray('  Invoke the /onekey-test skill to start the multi-agent pipeline.'));
    console.log(chalk.gray('  The test-designer agent will pick up the task from the task board.'));
    console.log('');
  });

// ─── run-case command ────────────────────────────────────────────────────────

async function runSelection(selection: string[] | string, options: { json: boolean }) {
  const { runCases } = await import('./run-handler.js');
  try {
    const result = await runCases(selection, options.json);
    if (options.json) {
      process.stdout.write(JSON.stringify(result, null, 2) + '\n');
    } else {
      const icon = result.ok ? chalk.green('PASSED') : chalk.red('FAILED');
      console.log(`\n  ${icon}  ${result.summary.passed}/${result.summary.total} passed (${result.summary.durationMs}ms)\n`);
      for (const c of result.cases) {
        const s = c.status === 'passed' ? chalk.green('PASS') : c.status === 'failed' ? chalk.red('FAIL') : chalk.gray('SKIP');
        console.log(`  ${s}  ${c.id} — ${c.name}${c.error ? chalk.red(` (${c.error})`) : ''}`);
      }
      console.log('');
    }
    process.exitCode = result.exitCode;
  } catch (error) {
    const message = (error as Error).message;
    if (options.json) {
      process.stdout.write(JSON.stringify({ ok: false, exitCode: 1, error: message, cases: [], timestamp: new Date().toISOString() }, null, 2) + '\n');
    } else {
      logger.error(message);
    }
    process.exitCode = 1;
  }
}

program
  .command('run-case')
  .description('Run specific test cases by ID and output JSON results')
  .argument('<ids...>', 'Test case IDs (e.g. SEARCH-001 SEARCH-002)')
  .option('--json', 'Output JSON to stdout (default: true)', true)
  .action(runSelection);

program
  .command('run-suite')
  .description('Run a test suite by filter (platform, category, or path prefix)')
  .argument('<filter>', 'Filter: platform (desktop), category (perps), or path prefix (desktop/perps)')
  .option('--json', 'Output JSON to stdout (default: true)', true)
  .action(runSelection);

// ─── preflight command ───────────────────────────────────────────────────────

program
  .command('preflight')
  .description('Check environment readiness (CDP, wallet, network, preconditions)')
  .option('--ids <ids>', 'Comma-separated test case IDs to check preconditions for')
  .option('--json', 'Output JSON to stdout (default: true)', true)
  .action(async (options: { ids?: string; json: boolean }) => {
    const { runPreflight } = await import('./preflight-handler.js');
    const caseIds = options.ids ? options.ids.split(',').map(s => s.trim()) : [];
    const result = await runPreflight(caseIds, options.json);
    if (options.json) {
      process.stdout.write(JSON.stringify(result, null, 2) + '\n');
    } else {
      const icon = result.ready ? chalk.green('READY') : chalk.red('NOT READY');
      console.log(`\n  ${icon}\n`);
      for (const check of result.checks) {
        const s = check.status === 'ok' ? chalk.green('OK') : check.status === 'warn' ? chalk.yellow('WARN') : chalk.red('BLOCK');
        console.log(`  ${s}  ${check.name}${check.message ? ` — ${check.message}` : ''}`);
      }
      if (result.skippedCases.length > 0) {
        console.log(chalk.yellow(`\n  Skipped cases: ${result.skippedCases.join(', ')}`));
      }
      console.log('');
    }
    process.exitCode = result.ready ? 0 : 1;
  });

// ─── status command ──────────────────────────────────────────────────────────

program
  .command('status')
  .description('Show current execution status or task board status')
  .option('--verbose', 'Show full task details', false)
  .option('--json', 'Output JSON to stdout', false)
  .action(async (options: { verbose: boolean; json: boolean }) => {
    if (options.json) {
      // Return executor state as JSON
      const { getState } = await import('../dashboard/test-executor.js');
      const state = getState();
      process.stdout.write(JSON.stringify(state, null, 2) + '\n');
      return;
    }

    // Original human-readable task board output
    const board = new TaskBoard();
    const tasks = board.getAllTasks();

    if (tasks.length === 0) {
      logger.info('Task board is empty. Run "init" then "run --scenario <path>" to start.');
      return;
    }

    console.log('');
    console.log(chalk.bold.white(`  Task Board (${tasks.length} tasks)`));
    console.log(chalk.gray('  ' + '='.repeat(72)));

    // Status summary
    const statusCounts: Record<string, number> = {};
    for (const task of tasks) {
      statusCounts[task.status] = (statusCounts[task.status] ?? 0) + 1;
    }

    const statusLine = Object.entries(statusCounts)
      .map(([status, count]) => {
        const colorFn = statusColor(status);
        return colorFn(`${status}: ${count}`);
      })
      .join('  ');
    console.log(`  ${statusLine}`);
    console.log('');

    // Task table
    const idWidth = 10;
    const typeWidth = 10;
    const statusWidth = 14;
    const assigneeWidth = 20;
    const titleWidth = 30;

    console.log(
      chalk.gray(
        `  ${'ID'.padEnd(idWidth)}${'Type'.padEnd(typeWidth)}${'Status'.padEnd(statusWidth)}${'Assignee'.padEnd(assigneeWidth)}${'Title'.padEnd(titleWidth)}`,
      ),
    );
    console.log(chalk.gray('  ' + '-'.repeat(idWidth + typeWidth + statusWidth + assigneeWidth + titleWidth)));

    for (const task of tasks) {
      const id = task.id.substring(0, 8);
      const type = task.type.padEnd(typeWidth);
      const status = statusColor(task.status)(task.status.padEnd(statusWidth));
      const assignee = (task.assignee ?? '-').padEnd(assigneeWidth);
      const title = task.title.length > titleWidth
        ? task.title.substring(0, titleWidth - 3) + '...'
        : task.title.padEnd(titleWidth);

      console.log(`  ${chalk.white(id.padEnd(idWidth))}${type}${status}${assignee}${title}`);

      if (options.verbose) {
        if (task.error) {
          console.log(chalk.red(`    Error: ${task.error}`));
        }
        if (task.dependencies.length > 0) {
          console.log(chalk.gray(`    Deps: ${task.dependencies.map((d) => d.substring(0, 8)).join(', ')}`));
        }
      }
    }

    console.log('');
  });

// ─── result command ──────────────────────────────────────────────────────────

program
  .command('result')
  .description('Query test results from shared/results/')
  .option('--id <id>', 'Filter results by ID substring')
  .option('--last <n>', 'Show only last N results', parseInt)
  .option('--json', 'Output JSON to stdout (default: true)', true)
  .action(async (options: { id?: string; last?: number; json: boolean }) => {
    const { queryResults } = await import('./result-handler.js');
    const result = queryResults({ id: options.id, last: options.last });
    if (options.json) {
      process.stdout.write(JSON.stringify(result, null, 2) + '\n');
    } else {
      console.log(`\n  ${result.count} result(s) found\n`);
      for (const r of result.results) {
        const status = (r.data as any)?.status;
        const icon = status === 'passed' ? chalk.green('PASS') : status === 'failed' ? chalk.red('FAIL') : chalk.gray('????');
        console.log(`  ${icon}  ${r.file}`);
      }
      console.log('');
    }
  });

// ─── report command ──────────────────────────────────────────────────────────

program
  .command('report')
  .description('Generate aggregated test report')
  .option('--last <n>', 'Show only last N reports', parseInt)
  .option('--json', 'Output JSON to stdout (default: true)', true)
  .action(async (options: { last?: number; json: boolean }) => {
    const { queryReports } = await import('./report-handler.js');
    const result = queryReports(options.last);
    if (options.json) {
      process.stdout.write(JSON.stringify(result, null, 2) + '\n');
    } else {
      console.log(`\n  ${result.reports.length} report(s)\n`);
      for (const r of result.reports) {
        console.log(chalk.bold(`  ${r.filename}`));
        console.log(chalk.gray(`  ${r.content.substring(0, 120)}...`));
        console.log('');
      }
      if (result.latestSummary) {
        const s = result.latestSummary;
        console.log(`  Summary: ${chalk.green(s.passed + ' passed')}, ${chalk.red(s.failed + ' failed')}, ${chalk.gray(s.skipped + ' skipped')} / ${s.total} total\n`);
      }
    }
  });

// ─── helpers ─────────────────────────────────────────────────────────────────

function statusColor(status: string): typeof chalk.white {
  switch (status) {
    case 'pending':
      return chalk.gray;
    case 'in_progress':
      return chalk.yellow;
    case 'completed':
      return chalk.green;
    case 'failed':
      return chalk.red;
    case 'blocked':
      return chalk.magenta;
    default:
      return chalk.white;
  }
}

program.parse();
