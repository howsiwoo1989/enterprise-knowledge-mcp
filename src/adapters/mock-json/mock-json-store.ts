import { open } from 'node:fs/promises';
import { deepFreeze, snapshotSchema, type GraphSnapshot } from '../../domain/graph.js';
import { KnowledgeError } from '../../domain/errors.js';
import type { KnowledgeStore } from '../../ports/knowledge-store.js';

export const MAX_SNAPSHOT_BYTES = 16 * 1024 * 1024;
export class MockJsonStore implements KnowledgeStore {
  private constructor(private readonly snapshot: GraphSnapshot) {}

  /** Path comes only from the composition root, never a Tool argument. */
  static async load(path: string | URL): Promise<MockJsonStore> {
    let handle;
    try {
      handle = await open(path, 'r');
      const stat = await handle.stat();
      if (!stat.isFile() || stat.size > MAX_SNAPSHOT_BYTES) throw new Error('File limit');
      // Read at most cap+1 even if the file grows after stat().
      const buffer = Buffer.alloc(Math.min(stat.size + 1, MAX_SNAPSHOT_BYTES + 1));
      let offset = 0;
      while (offset < buffer.length) {
        const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, null);
        if (bytesRead === 0) break;
        offset += bytesRead;
      }
      if (offset > stat.size || offset > MAX_SNAPSHOT_BYTES) throw new Error('File changed or exceeded limit');
      return MockJsonStore.fromSnapshot(JSON.parse(buffer.subarray(0, offset).toString('utf8').replace(/^\uFEFF/, '')));
    } catch {
      throw new KnowledgeError('DATA_UNAVAILABLE', 'Knowledge data could not be loaded.');
    } finally { await handle?.close(); }
  }

  static fromSnapshot(input: unknown): MockJsonStore {
    const result = snapshotSchema.safeParse(input);
    if (!result.success || result.data.nodes.some(n => n.source.provider !== 'mock' || n.source.externalId !== n.id)) {
      throw new KnowledgeError('DATA_UNAVAILABLE', 'Knowledge data is invalid.');
    }
    return new MockJsonStore(deepFreeze(result.data));
  }
  async getSnapshot(): Promise<GraphSnapshot> { return this.snapshot; }
}
