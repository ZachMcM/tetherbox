import { randomBytes } from "node:crypto";
import { constants, type Dirent } from "node:fs";
import {
  link,
  lstat,
  mkdir,
  open,
  opendir,
  readdir,
  readFile,
  readlink,
  realpath,
  rename,
  rm,
  writeFile,
  type FileHandle,
} from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

export const MAX_CONFIG_JSON_BYTES = 1024 * 1024;
export const MAX_TRANSCRIPT_BYTES = 50 * 1024 * 1024;
export const MAX_DIRECTORY_ENTRIES = 10_000;

export type ContainedFileErrorKind = "escapes-root" | "symlink" | "not-regular-file" | "too-large";

export class ContainedFileError extends Error {
  readonly kind: ContainedFileErrorKind;

  constructor(kind: ContainedFileErrorKind, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "ContainedFileError";
    this.kind = kind;
  }
}

function hasErrno(error: unknown, code: string): boolean {
  return error instanceof Error && "code" in error && error.code === code;
}

export function isMissing(error: unknown): boolean {
  return hasErrno(error, "ENOENT");
}

export function isAlreadyExists(error: unknown): boolean {
  return hasErrno(error, "EEXIST");
}

export async function pathExists(path: string): Promise<boolean> {
  try {
    await lstat(path);

    return true;
  } catch (error) {
    if (isMissing(error)) {
      return false;
    }

    throw error;
  }
}

export async function writeFileAtomically(
  path: string,
  content: string,
  { mode, ifExists = "replace" }: { mode?: number; ifExists?: "replace" | "fail" } = {},
): Promise<void> {
  const tmpPath = `${path}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;

  try {
    await writeFile(tmpPath, content, { flag: "wx", mode });
    if (ifExists === "fail") {
      await link(tmpPath, path);
    } else {
      await rename(tmpPath, path);
    }
  } finally {
    await rm(tmpPath, { force: true });
  }
}

export function jsonFileContent(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function relativeWithin(root: string, target: string, { allowSame = false } = {}): string {
  const rel = relative(root, target);

  if ((!allowSame && rel === "") || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    throw new ContainedFileError("escapes-root", `${target} must be inside ${root}`);
  }

  return rel;
}

export function assertContainedPath(root: string, target: string): void {
  relativeWithin(resolve(root), resolve(target));
}

export async function assertContainedDirectory(root: string, dir: string): Promise<string> {
  const resolvedRoot = resolve(root);
  const resolvedDir = resolve(dir);
  const rel = relativeWithin(resolvedRoot, resolvedDir, { allowSame: true });
  const stats = await lstat(resolvedDir);

  if (stats.isSymbolicLink()) {
    throw new ContainedFileError("symlink", `${dir} must be a directory without symlinks`);
  }

  if (!stats.isDirectory()) {
    throw new ContainedFileError("not-regular-file", `${dir} must be a directory`);
  }

  const [realRoot, realDir] = await Promise.all([realpath(resolvedRoot), realpath(resolvedDir)]);
  const expected = rel === "" ? realRoot : join(realRoot, rel);

  if (realDir !== expected) {
    throw new ContainedFileError("symlink", `${dir} must be inside ${root} without symlinks`);
  }

  return realDir;
}

async function assertNoSymlinkSegments(
  realRoot: string,
  rel: string,
  target: string,
  root: string,
): Promise<void> {
  if (rel === "") {
    return;
  }

  let current = realRoot;
  const segments = rel.split(sep);

  for (let i = 0; i < segments.length; i += 1) {
    current = join(current, segments[i]!);

    const segmentStats = await lstat(current);

    if (segmentStats.isSymbolicLink()) {
      throw new ContainedFileError("symlink", `${target} must be inside ${root} without symlinks`);
    }

    if (i < segments.length - 1 && !segmentStats.isDirectory()) {
      throw new ContainedFileError("not-regular-file", `${target} must be inside ${root}`);
    }
  }
}

async function verifyOpenHandleContainment({
  handle,
  dev,
  ino,
  realRoot,
  rel,
  expected,
  resolvedTarget,
  target,
  root,
}: {
  handle: FileHandle;
  dev: number;
  ino: number;
  realRoot: string;
  rel: string;
  expected: string;
  resolvedTarget: string;
  target: string;
  root: string;
}): Promise<void> {
  if (process.platform === "linux") {
    const fdPath = await readlink(`/proc/self/fd/${handle.fd}`);

    if (fdPath !== expected) {
      throw new ContainedFileError("symlink", `${target} must be inside ${root} without symlinks`);
    }

    return;
  }

  await assertNoSymlinkSegments(realRoot, rel, target, root);

  const [realTarget, pathStats] = await Promise.all([realpath(resolvedTarget), lstat(expected)]);

  if (realTarget !== expected || pathStats.dev !== dev || pathStats.ino !== ino) {
    throw new ContainedFileError("symlink", `${target} changed while opening`);
  }
}

async function openSegmentNoFollowOnLinux(
  realRoot: string,
  rel: string,
  target: string,
  root: string,
  { directory }: { directory: boolean },
): Promise<FileHandle> {
  let current = await open(realRoot, constants.O_RDONLY | constants.O_DIRECTORY);

  if (rel === "") {
    return current;
  }

  const segments = rel.split(sep);

  for (let i = 0; i < segments.length; i += 1) {
    const isLast = i === segments.length - 1;
    const segment = segments[i]!;

    let next: FileHandle;

    try {
      next = await open(
        `/proc/self/fd/${current.fd}/${segment}`,
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
      );
    } catch (error) {
      await current.close();

      if (hasErrno(error, "ELOOP")) {
        throw new ContainedFileError(
          "symlink",
          `${target} must be inside ${root} without symlinks`,
          { cause: error },
        );
      }

      if (hasErrno(error, "ENOTDIR")) {
        throw new ContainedFileError(
          "not-regular-file",
          directory ? `${target} must be a directory` : `${target} must be inside ${root}`,
          { cause: error },
        );
      }

      if (hasErrno(error, "EISDIR")) {
        throw new ContainedFileError("not-regular-file", `${target} must be a regular file`, {
          cause: error,
        });
      }

      throw error;
    }

    await current.close();

    if (!isLast) {
      try {
        const stats = await next.stat();

        if (!stats.isDirectory()) {
          throw new ContainedFileError("not-regular-file", `${target} must be inside ${root}`);
        }
      } catch (error) {
        await next.close();
        throw error;
      }
    }

    current = next;
  }

  return current;
}

async function openTargetNoFollow(
  realRoot: string,
  rel: string,
  resolvedTarget: string,
  target: string,
  root: string,
  { directory }: { directory: boolean },
): Promise<FileHandle> {
  if (process.platform === "linux") {
    return openSegmentNoFollowOnLinux(realRoot, rel, target, root, { directory });
  }

  await assertNoSymlinkSegments(realRoot, rel, target, root);

  try {
    return await open(
      resolvedTarget,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
  } catch (error) {
    if (hasErrno(error, "ELOOP")) {
      throw new ContainedFileError(
        "symlink",
        directory
          ? `${target} must be a directory without symlinks`
          : `${target} must be inside ${root} without symlinks`,
        { cause: error },
      );
    }

    if (hasErrno(error, "ENOTDIR")) {
      throw new ContainedFileError(
        "not-regular-file",
        directory ? `${target} must be a directory` : `${target} must be inside ${root}`,
        { cause: error },
      );
    }

    if (hasErrno(error, "EISDIR")) {
      throw new ContainedFileError("not-regular-file", `${target} must be a regular file`, {
        cause: error,
      });
    }

    throw error;
  }
}

async function openContainedDirectory(
  root: string,
  dir: string,
): Promise<{
  handle: FileHandle;
  realRoot: string;
  rel: string;
  resolvedDir: string;
  expected: string;
  dev: number;
  ino: number;
}> {
  const resolvedRoot = resolve(root);
  const resolvedDir = resolve(dir);
  const rel = relativeWithin(resolvedRoot, resolvedDir, { allowSame: true });
  const realRoot = await realpath(resolvedRoot);
  const expected = rel === "" ? realRoot : join(realRoot, rel);
  const handle = await openTargetNoFollow(realRoot, rel, resolvedDir, dir, root, {
    directory: true,
  });

  try {
    const stats = await handle.stat();

    if (!stats.isDirectory()) {
      throw new ContainedFileError("not-regular-file", `${dir} must be a directory`);
    }

    await verifyOpenHandleContainment({
      handle,
      dev: stats.dev,
      ino: stats.ino,
      realRoot,
      rel,
      expected,
      resolvedTarget: resolvedDir,
      target: dir,
      root,
    });

    return { handle, realRoot, rel, resolvedDir, expected, dev: stats.dev, ino: stats.ino };
  } catch (error) {
    await handle.close();
    throw error;
  }
}

export async function readContainedDirectory(
  root: string,
  dir: string,
  { maxEntries = MAX_DIRECTORY_ENTRIES }: { maxEntries?: number } = {},
): Promise<string[]> {
  const entries = await readContainedDirectoryEntries(root, dir, { maxEntries });

  return entries.map((entry) => entry.name);
}

export async function readContainedDirectoryEntries(
  root: string,
  dir: string,
  { maxEntries = MAX_DIRECTORY_ENTRIES }: { maxEntries?: number } = {},
): Promise<Dirent[]> {
  const { handle, realRoot, rel, resolvedDir, expected, dev, ino } = await openContainedDirectory(
    root,
    dir,
  );

  try {
    const listTarget = process.platform === "linux" ? `/proc/self/fd/${handle.fd}` : resolvedDir;
    const entries: Dirent[] = [];
    const dirStream = await opendir(listTarget);

    for await (const entry of dirStream) {
      if (entries.length >= maxEntries) {
        throw new ContainedFileError(
          "too-large",
          `${dir} exceeds maximum allowed entry count of ${maxEntries}`,
        );
      }

      entries.push(entry);
    }

    if (process.platform !== "linux") {
      await verifyOpenHandleContainment({
        handle,
        dev,
        ino,
        realRoot,
        rel,
        expected,
        resolvedTarget: resolvedDir,
        target: dir,
        root,
      });
    }

    return entries;
  } finally {
    await handle.close();
  }
}

async function openContainedFile(
  root: string,
  path: string,
  { maxBytes }: { maxBytes: number },
): Promise<FileHandle> {
  const resolvedRoot = resolve(root);
  const resolvedPath = resolve(path);
  const rel = relativeWithin(resolvedRoot, resolvedPath);
  const realRoot = await realpath(resolvedRoot);
  const expected = join(realRoot, rel);
  const handle = await openTargetNoFollow(realRoot, rel, resolvedPath, path, root, {
    directory: false,
  });

  try {
    const stats = await handle.stat();

    if (!stats.isFile()) {
      throw new ContainedFileError("not-regular-file", `${path} must be a regular file`);
    }

    await verifyOpenHandleContainment({
      handle,
      dev: stats.dev,
      ino: stats.ino,
      realRoot,
      rel,
      expected,
      resolvedTarget: resolvedPath,
      target: path,
      root,
    });

    if (stats.size > maxBytes) {
      throw new ContainedFileError(
        "too-large",
        `${path} exceeds maximum allowed size of ${maxBytes} bytes`,
      );
    }

    return handle;
  } catch (error) {
    await handle.close();
    throw error;
  }
}

export async function assertContainedFile(
  root: string,
  path: string,
  options: { maxBytes: number },
): Promise<void> {
  const handle = await openContainedFile(root, path, options);

  await handle.close();
}

export async function readContainedFile(
  root: string,
  path: string,
  { maxBytes }: { maxBytes: number },
): Promise<Buffer> {
  const handle = await openContainedFile(root, path, { maxBytes });

  try {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    const chunkSize = Math.min(64 * 1024, maxBytes + 1);

    while (true) {
      const remaining = maxBytes + 1 - totalBytes;
      const buf = Buffer.allocUnsafe(Math.min(chunkSize, remaining));
      const { bytesRead } = await handle.read(buf, 0, buf.length, null);

      if (bytesRead === 0) {
        break;
      }

      totalBytes += bytesRead;

      if (totalBytes > maxBytes) {
        throw new ContainedFileError(
          "too-large",
          `${path} exceeds maximum allowed size of ${maxBytes} bytes`,
        );
      }

      chunks.push(bytesRead === buf.length ? buf : buf.subarray(0, bytesRead));
    }

    return Buffer.concat(chunks, totalBytes);
  } finally {
    await handle.close();
  }
}

export async function readContainedUtf8(
  root: string,
  path: string,
  options: { maxBytes: number },
): Promise<string> {
  return (await readContainedFile(root, path, options)).toString("utf8");
}

export async function readContainedJson(
  root: string,
  path: string,
  { maxBytes = MAX_CONFIG_JSON_BYTES }: { maxBytes?: number } = {},
): Promise<unknown> {
  return JSON.parse(await readContainedUtf8(root, path, { maxBytes }));
}

export interface SchemaParser<T> {
  parse(input: unknown): T;
}

export interface KeyedJsonStoreOptions<K extends string, V> {
  readonly dir: string;
  readonly keySchema: SchemaParser<K>;
  readonly valueSchema: SchemaParser<V>;
}

export interface KeyedJsonStore<K extends string, V> {
  read(key: K): Promise<V | undefined>;
  write(key: K, value: V): Promise<void>;
  delete(key: K): Promise<void>;
  keys(): Promise<K[]>;
  entries(): Promise<Array<{ key: K; value: V }>>;
}

/**
 * One JSON file per key in a 0700 directory, written atomically with mode 0600 so only the
 * daemon's OS user can read it.
 */
export function createKeyedJsonStore<K extends string, V>({
  dir,
  keySchema,
  valueSchema,
}: KeyedJsonStoreOptions<K, V>): KeyedJsonStore<K, V> {
  const fileFor = (key: K) => join(dir, `${key}.json`);

  const read = async (key: K): Promise<V | undefined> => {
    try {
      return valueSchema.parse(JSON.parse(await readFile(fileFor(key), "utf8")));
    } catch (error) {
      if (isMissing(error)) {
        return undefined;
      }

      const message = error instanceof Error ? error.message : String(error);

      throw new Error(`could not read ${fileFor(key)}: ${message}`, { cause: error });
    }
  };

  const keys = async (): Promise<K[]> => {
    try {
      const files = await readdir(dir);

      return files
        .filter((file) => file.endsWith(".json"))
        .flatMap((file) => {
          try {
            return [keySchema.parse(file.slice(0, -".json".length))];
          } catch {
            console.error(`skipping unrecognized entry ${file} in ${dir}`);

            return [];
          }
        })
        .toSorted((a, b) => a.localeCompare(b));
    } catch (error) {
      if (isMissing(error)) {
        return [];
      }

      throw error;
    }
  };

  return {
    read,
    async write(key, value) {
      await mkdir(dir, { recursive: true, mode: 0o700 });

      await writeFileAtomically(fileFor(key), JSON.stringify(value), { mode: 0o600 });
    },
    async delete(key) {
      await rm(fileFor(key), { force: true });
    },
    keys,
    async entries() {
      const items: Array<{ key: K; value: V }> = [];

      for (const key of await keys()) {
        try {
          const value = await read(key);

          if (value !== undefined) {
            items.push({ key, value });
          }
        } catch (error) {
          console.error(`skipping unreadable entry ${key} in ${dir}`, error);
        }
      }

      return items;
    },
  };
}

export interface KeyedLock<K extends string> {
  withLock<T>(key: K, task: () => Promise<T>): Promise<T>;
}

/**
 * Serializes async operations per key so concurrent token refreshes or writes never race.
 */
export function createKeyedLock<K extends string>(): KeyedLock<K> {
  const locks = new Map<K, Promise<unknown>>();

  return {
    withLock<T>(key: K, task: () => Promise<T>): Promise<T> {
      const next = (locks.get(key) ?? Promise.resolve()).catch(() => undefined).then(task);

      locks.set(key, next);

      return next;
    },
  };
}
