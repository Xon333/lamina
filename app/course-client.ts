import {useEffect, useState} from 'react';
import type {CatalogueSnapshot} from './catalogue-client';
import {validateCourseOverlay, type CourseRuntimeResponse} from './course';

type SettledCourse =
  | {status: 'unavailable' | 'error'}
  | {status: 'ready'; runtime: CourseRuntimeResponse};
type PrivateCourseState = SettledCourse | {status: 'loading'};
export type CourseStatus = PrivateCourseState['status'];

const LOADING: PrivateCourseState = {status: 'loading'};

export async function verifyCourseRuntime(
  input: unknown,
  catalogue: CatalogueSnapshot,
): Promise<CourseRuntimeResponse> {
  if (!input || typeof input !== 'object') throw new Error('Invalid course response.');
  const payload = input as Record<string, unknown>;
  const sha = payload.catalogBlobSha;
  if (typeof sha !== 'string' || !/^[a-f0-9]{40}$/.test(sha))
    throw new Error('Missing catalogue verification.');
  if (!payload.links || typeof payload.links !== 'object')
    throw new Error('Invalid source navigation.');
  const {vaultRoot, vaultName, noteBaseUrl} = payload.links as Record<string, unknown>;
  if (
    typeof vaultRoot !== 'string' ||
    !(vaultName === null || typeof vaultName === 'string') ||
    !(noteBaseUrl === null || typeof noteBaseUrl === 'string')
  )
    throw new Error('Invalid source navigation.');
  if (globalThis.crypto?.subtle) {
    const bytes = new Uint8Array(catalogue.bytes);
    const header = new TextEncoder().encode(`blob ${bytes.byteLength}\0`);
    const blob = new Uint8Array(header.length + bytes.byteLength);
    blob.set(header);
    blob.set(bytes, header.length);
    const digest = await crypto.subtle.digest('SHA-1', blob);
    const actual = Array.from(new Uint8Array(digest), (byte) =>
      byte.toString(16).padStart(2, '0'),
    ).join('');
    if (actual !== sha) throw new Error('The course and viewer catalogues do not match.');
  }
  const course = validateCourseOverlay(payload.course, catalogue.atlas, sha);
  return {course, catalogBlobSha: sha, links: {vaultRoot, vaultName, noteBaseUrl}};
}

export async function fetchPrivateCourse(
  catalogue: CatalogueSnapshot,
  signal: AbortSignal,
): Promise<SettledCourse> {
  if (!document.querySelector('meta[name="lamina-private-course"][content="enabled"]'))
    return {status: 'unavailable'};
  const response = await fetch('/api/course', {
    signal,
    cache: 'no-store',
    credentials: 'same-origin',
  });
  signal.throwIfAborted();
  if (
    response.status === 404 ||
    (response.ok && !response.headers.get('content-type')?.includes('application/json'))
  )
    return {status: 'unavailable'};
  if (!response.ok) throw new Error('Private runtime unavailable.');
  const payload: unknown = await response.json();
  signal.throwIfAborted();
  const runtime = await verifyCourseRuntime(payload, catalogue);
  signal.throwIfAborted();
  return {status: 'ready', runtime};
}

export function usePrivateCourse(catalogue: CatalogueSnapshot | null): PrivateCourseState {
  const [completed, setCompleted] = useState<{
    catalogue: CatalogueSnapshot;
    result: SettledCourse;
  } | null>(null);
  useEffect(() => {
    if (!catalogue) return;
    const abort = new AbortController();
    const publish = (result: SettledCourse) => {
      if (!abort.signal.aborted) setCompleted({catalogue, result});
    };
    void fetchPrivateCourse(catalogue, abort.signal).then(publish, () =>
      publish({status: 'error'}),
    );
    return () => abort.abort();
  }, [catalogue]);
  return completed?.catalogue === catalogue ? completed.result : LOADING;
}
