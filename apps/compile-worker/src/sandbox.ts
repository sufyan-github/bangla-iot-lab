import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { RunningConfig, SandboxMode, SandboxSetting, WorkerConfig } from './config';

export interface RunResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

const MAX_OUTPUT_BYTES = 256 * 1024;

/**
 * Builds the bubblewrap command line for one job. Inside the sandbox the
 * process sees only a read-only /usr (the toolchain), an empty /tmp and the
 * job directory mounted at /work. There is no network, no /etc, no /home and
 * no environment, so `#include "/etc/passwd"` or `.incbin` have nothing to read.
 */
function bwrapArgs(
  jobDir: string,
  tool: string,
  args: string[],
  readOnlyPaths: string[],
  env: Record<string, string>,
): string[] {
  return [
    '--unshare-all',
    '--die-with-parent',
    '--new-session',
    '--clearenv',
    '--setenv',
    'PATH',
    '/usr/bin',
    '--ro-bind',
    '/usr',
    '/usr',
    '--symlink',
    'usr/bin',
    '/bin',
    '--symlink',
    'usr/lib',
    '/lib',
    '--symlink',
    'usr/lib64',
    '/lib64',
    '--proc',
    '/proc',
    '--dev',
    '/dev',
    '--tmpfs',
    '/tmp',
    ...Object.entries(env).flatMap(([name, value]) => ['--setenv', name, value]),
    // Extra read-only inputs (the Arduino core), visible at their real paths.
    ...readOnlyPaths.flatMap((dir) => ['--ro-bind', dir, dir]),
    '--bind',
    jobDir,
    '/work',
    '--chdir',
    '/work',
    tool,
    ...args,
  ];
}

/**
 * Runs one toolchain command against the files in `jobDir`. Never goes through
 * a shell, so nothing in the student's source can become a command.
 */
export function runTool(
  mode: SandboxMode,
  jobDir: string,
  tool: string,
  args: string[],
  timeoutMs: number,
  readOnlyPaths: string[] = [],
  /** Extra environment for the tool. Never taken from a request. */
  env: Record<string, string> = {},
): Promise<RunResult> {
  const [command, commandArgs] =
    mode === 'bwrap' ? ['bwrap', bwrapArgs(jobDir, tool, args, readOnlyPaths, env)] : [tool, args];

  return new Promise((resolve, reject) => {
    execFile(
      command,
      commandArgs,
      {
        cwd: jobDir,
        timeout: timeoutMs,
        killSignal: 'SIGKILL',
        maxBuffer: MAX_OUTPUT_BYTES,
        env: { PATH: '/usr/bin:/bin', LC_ALL: 'C', ...env },
      },
      (error, stdout, stderr) => {
        if (error && typeof error.code === 'string' && error.code === 'ENOENT') {
          reject(new Error(`Cannot run "${command}": not installed`));
          return;
        }
        resolve({
          exitCode: error ? (typeof error.code === 'number' ? error.code : 1) : 0,
          stdout,
          stderr,
          timedOut: Boolean(error?.killed),
        });
      },
    );
  });
}

/** Whether bubblewrap can start a tool here, and if not, what it said. */
export async function probeBubblewrap(
  probeDir: string,
): Promise<{ works: true } | { works: false; reason: string }> {
  try {
    const probe = await runTool('bwrap', probeDir, 'avr-gcc', ['--version'], 5_000);
    if (probe.exitCode === 0) return { works: true };
    return { works: false, reason: probe.stderr.trim().slice(0, 200) || `exit ${probe.exitCode}` };
  } catch (error) {
    return { works: false, reason: (error as Error).message };
  }
}

/**
 * The isolation the worker will use, decided at start-up: `bwrap` must work
 * where it is asked for (or the worker refuses to start); `auto` takes it when
 * it works and falls back to the container itself (D-124).
 */
export async function chooseSandbox(
  setting: SandboxSetting,
  probeDir: string,
  /** How bubblewrap is tried: replaced in tests. */
  tryBubblewrap = probeBubblewrap,
): Promise<{ mode: SandboxMode; bubblewrap: 'works' | string | null }> {
  if (setting !== 'bwrap' && setting !== 'auto') return { mode: setting, bubblewrap: null };
  const probe = await tryBubblewrap(probeDir);
  if (probe.works) return { mode: 'bwrap', bubblewrap: 'works' };
  if (setting === 'bwrap') {
    throw new Error(
      `COMPILE_SANDBOX=bwrap but bubblewrap could not start avr-gcc: ${probe.reason}\n` +
        'Install bubblewrap and avr-gcc, or run the worker in its container with COMPILE_SANDBOX=container.',
    );
  }
  return { mode: 'container', bubblewrap: probe.reason };
}

/** The configuration with its isolation decided, and what bubblewrap said when it was tried. */
export async function settleSandbox(
  configured: WorkerConfig,
): Promise<{ config: RunningConfig; bubblewrap: 'works' | string | null }> {
  const probeDir = await mkdtemp(path.join(tmpdir(), 'banglalab-probe-'));
  try {
    const { mode, bubblewrap } = await chooseSandbox(configured.sandbox, probeDir);
    return { config: { ...configured, sandbox: mode }, bubblewrap };
  } finally {
    await rm(probeDir, { recursive: true, force: true });
  }
}
