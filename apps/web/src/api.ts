/**
 * True when this build of the application carries the ESP32 chip emulator. It
 * is built separately and may be left out.
 */
export async function hasChipEmulator(): Promise<boolean> {
  try {
    const response = await fetch('/esp32sim/SOURCE.txt');
    return response.ok && (await response.text()).startsWith('esp32sim.wasm');
  } catch {
    return false;
  }
}

/**
 * True for a build of the lab with no server (`VITE_LAB_ONLY=1`), as on a free
 * static host: no compiling of the student's own code, no accounts. The
 * simulation, the lessons and the ready-made programs all work without one.
 */
export const LAB_ONLY: boolean = import.meta.env.VITE_LAB_ONLY === '1';

/**
 * True when schools are open (`VITE_SCHOOLS=1`): teachers' accounts, classes,
 * class codes and lab passes. Off until the server has them (D-158); its own
 * switch is the variable SCHOOLS.
 */
export const SCHOOLS_OPEN: boolean = import.meta.env.VITE_SCHOOLS === '1';

/** Base URL of the API. Only compiling needs it; everything else works offline. */
export const API_URL: string = import.meta.env.VITE_API_URL ?? 'http://localhost:4000';

export type CompileResult =
  | { ok: true; hex: string; flashBytes: number }
  | {
      ok: false;
      reason: 'compile-error' | 'timeout' | 'program-too-large';
      diagnostics: { file?: string; line: number; severity: string; message: string }[];
    };

/**
 * Compiles an Arduino sketch on the server for a kind of board. `hex` in the
 * result is the built program as text. Rejects when the server cannot be reached.
 */
export async function compileSketch(
  source: string,
  board: 'uno' | 'esp32' = 'uno',
  /** ESP32 only: `emulator` asks for real firmware for the chip emulator. */
  engine?: 'library' | 'emulator',
  /** The sketch's other files, its tabs besides the main one. */
  files: readonly { name: string; source: string }[] = [],
): Promise<CompileResult> {
  if (LAB_ONLY) throw new Error('this build of the lab has no compile server');
  const response = await fetch(`${API_URL}/v1/compile`, {
    method: 'POST',
    // Compiling is for people signed in (D-154).
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      board,
      language: 'arduino',
      source,
      ...(engine ? { engine } : {}),
      ...(files.length
        ? { files: files.map((file) => ({ name: file.name, content: file.source })) }
        : {}),
    }),
  });
  if (!response.ok) {
    const answer = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(answer?.error ?? `compile request failed: ${response.status}`);
  }
  return response.json();
}
