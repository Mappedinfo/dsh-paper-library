/** Windows does not expose directory fsync through Node's file handles.
 * File data is still flushed before replacement. A rename is atomic, but this
 * fallback does not promise directory-entry durability after a power loss.
 */
import { constants } from 'node:fs';
import { open, rename } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';

const TRANSIENT_WINDOWS_RENAME = new Set(['EACCES', 'EBUSY', 'EPERM']);

/** Replace a file with bounded retries for transient Windows sharing interference. */
export async function renameAtomic(source, target, {
  platform = process.platform, renameFile = rename,
  initialDelayMs = 20, maxDelayMs = 200, retryLimit = 8,
} = {}) {
  let delay = initialDelayMs;
  for (let retry = 0;; retry += 1) {
    try { await renameFile(source, target); return; }
    catch (error) {
      if (platform !== 'win32' || !TRANSIENT_WINDOWS_RENAME.has(error?.code) || retry >= retryLimit) throw error;
    }
    await wait(delay);
    delay = Math.min(delay * 2, maxDelayMs);
  }
}

export async function syncDirectory(path, { platform = process.platform, openDirectory = open } = {}) {
  if (platform === 'win32') return;
  const directory = await openDirectory(path, constants.O_RDONLY | (constants.O_DIRECTORY ?? 0) | (constants.O_NOFOLLOW ?? 0));
  try { await directory.sync(); } finally { await directory.close(); }
}
