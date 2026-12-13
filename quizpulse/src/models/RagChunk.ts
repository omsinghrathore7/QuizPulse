import mongoose, { Document, Model, Schema } from 'mongoose';

export const VECTOR_SEARCH_INDEX_NAME =
  process.env.MONGODB_VECTOR_INDEX || 'rag_chunks_vector_index';

export interface IRagChunk extends Document {
  documentId: string;
  ownerId: string;
  documentName: string;
  chunkIndex: number;
  pageNumber: number;
  text: string;
  embedding: number[];
  createdAt: Date;
}

const RagChunkSchema = new Schema<IRagChunk>(
  {
    documentId: {
      type: String,
      required: true,
      index: true,
    },
    ownerId: {
      type: String,
      required: true,
      index: true,
    },
    documentName: {
      type: String,
      required: true,
    },
    chunkIndex: {
      type: Number,
      required: true,
    },
    pageNumber: {
      type: Number,
      default: 1,
    },
    text: {
      type: String,
      required: true,
    },
    embedding: {
      type: [Number],
      required: true,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    collection: 'rag_chunks',
  }
);

RagChunkSchema.index({ ownerId: 1, documentId: 1, chunkIndex: 1 });

export const RagChunk: Model<IRagChunk> =
  mongoose.models.RagChunk ||
  mongoose.model<IRagChunk>('RagChunk', RagChunkSchema);

let indexAttempted = false;

/**
 * Best-effort idempotent creation of the MongoDB Atlas Vector Search index
 * (`rag_chunks_vector_index`) when connected to an Atlas Search-capable cluster.
 */
export async function ensureAtlasVectorIndex(): Promise<void> {
  if (indexAttempted || mongoose.connection.readyState !== 1) return;
  indexAttempted = true;
  try {
    const col = RagChunk.collection as unknown as {
      createSearchIndex?: (def: Record<string, unknown>) => Promise<unknown>;
    };
    if (typeof col.createSearchIndex !== 'function') return;

    await col.createSearchIndex({
      name: VECTOR_SEARCH_INDEX_NAME,
      type: 'vectorSearch',
      definition: {
        fields: [
          {
            type: 'vector',
            path: 'embedding',
            numDimensions: 768,
            similarity: 'cosine',
          },
          {
            type: 'filter',
            path: 'ownerId',
          },
          {
            type: 'filter',
            path: 'documentId',
          },
        ],
      },
    });
  } catch {
    // Expected silently on local/Railway Community MongoDB or if index already exists
  }
}
