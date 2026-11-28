// app/src/ops/artifact-files.ts
// Who may read an artifact's file follows its rights status (change brief 0.1, section 7; CAP-ART-003..005).
// An artifact's metadata names its file as `file: artifacts/<id>/<name>` (decision 0010). The commons' own
// definition stays in the repository (fullText), not in R2.

import { Artifact } from '../content/types';

/** public: anyone with access may read and download; agents: Holon and the agents only, no download; none: no file */
export type FileAccess = 'public' | 'agents' | 'none';

const PUBLIC = new Set(['own-work', 'open-licence', 'public-domain']);

/**
 * The access an artifact's file gets from its rights status. Permission granted defaults to agents only; recorded
 * terms that allow more are written as `rights.terms: public` in the artifact's metadata.
 */
export function fileAccess(rights: Pick<Artifact['rights'], 'status'> & { terms?: string }): FileAccess {
  if (PUBLIC.has(rights.status)) return 'public';
  if (rights.status === 'permission-granted') return rights.terms === 'public' ? 'public' : 'agents';
  return 'none';
}

/** Whether a file may go into the public export (the export is a download, so only public files) */
export function exportable(rights: Pick<Artifact['rights'], 'status'> & { terms?: string }): boolean {
  return fileAccess(rights) === 'public';
}

/** The storage key an artifact's metadata may name: artifacts/<its id>/<file name> */
export function validFileKey(artifactId: string, key: string): boolean {
  return key.startsWith(`artifacts/${artifactId}/`) && !key.includes('..') && /^[\w./-]+$/.test(key);
}
