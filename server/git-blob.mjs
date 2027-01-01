import {createHash} from 'node:crypto';

/**
 * @param {Uint8Array} bytes
 */
export function gitBlobSha(bytes) {
  return createHash('sha1').update(`blob ${bytes.byteLength}\0`).update(bytes).digest('hex');
}
