export type ExecResult = {
  exitCode: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  truncated: boolean;
};

export interface Sandbox {
  readonly kind: "local" | "docker";
  readonly workdir: string;
  writeFile(relativePath: string, content: string): Promise<void>;
  readFile(relativePath: string, maxBytes?: number): Promise<string>;
  listFiles(): Promise<string[]>;
  exec(argv: readonly string[], timeoutMs: number): Promise<ExecResult>;
  dispose(): Promise<void>;
}

export const OUTPUT_CAP = 64_000;
export const FILE_CAP = 200_000;
