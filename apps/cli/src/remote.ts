import { spawn, type ChildProcess } from "node:child_process";
import { text } from "node:stream/consumers";

function shellQuote(arg: string): string {
  return `'${arg.replaceAll("'", `'\\''`)}'`;
}

function sshExitCode(child: ChildProcess): Promise<number> {
  return new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (code) => resolve(code ?? 1));
  });
}

export function runRemote(alias: string, args: readonly string[]): Promise<number> {
  return sshExitCode(
    spawn("ssh", ["-t", "--", alias, ...args.map(shellQuote)], {
      stdio: "inherit",
    }),
  );
}

export async function captureRemote(alias: string, args: readonly string[]) {
  const child = spawn(
    "ssh",
    ["-T", "-o", "ConnectTimeout=10", "--", alias, ...args.map(shellQuote)],
    {
      stdio: ["inherit", "pipe", "inherit"],
    },
  );
  const [code, stdout] = await Promise.all([sshExitCode(child), text(child.stdout)]);

  return { code, stdout };
}
