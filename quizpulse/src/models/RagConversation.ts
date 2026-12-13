import mongoose, { Document, Model, Schema } from 'mongoose';

export interface IRagSourceCitation {
  documentId: string;
  documentName: string;
  chunkIndex: number;
  pageNumber: number;
  score: number;
  excerpt: string;
}

export interface IRagChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  model?: string;
  mode?: 'general' | 'rag' | 'web';
  sources?: IRagSourceCitation[];
  createdAt: Date;
}

export interface IRagConversation extends Document {
  ownerId: string;
  title: string;
  documentIds: string[];
  messages: IRagChatMessage[];
  createdAt: Date;
  updatedAt: Date;
}

const RagSourceCitationSchema = new Schema<IRagSourceCitation>(
  {
    documentId: { type: String, default: '' },
    documentName: { type: String, required: true },
    chunkIndex: { type: Number, default: 0 },
    pageNumber: { type: Number, default: 1 },
    score: { type: Number, default: 0 },
    excerpt: { type: String, default: '' },
  },
  { _id: false }
);

const RagChatMessageSchema = new Schema<IRagChatMessage>(
  {
    id: { type: String, required: true },
    role: { type: String, enum: ['user', 'assistant'], required: true },
    content: { type: String, required: true },
    model: { type: String, default: '' },
    mode: { type: String, enum: ['general', 'rag', 'web'], default: 'general' },
    sources: { type: [RagSourceCitationSchema], default: [] },
    createdAt: { type: Date, default: () => new Date() },
  },
  { _id: false }
);

const RagConversationSchema = new Schema<IRagConversation>(
  {
    ownerId: {
      type: String,
      required: true,
      index: true,
    },
    title: {
      type: String,
      default: 'Document RAG Chat',
      trim: true,
      maxlength: 140,
    },
    documentIds: {
      type: [String],
      default: [],
    },
    messages: {
      type: [RagChatMessageSchema],
      default: [],
    },
  },
  {
    timestamps: true,
    collection: 'rag_conversations',
  }
);

RagConversationSchema.index({ ownerId: 1, updatedAt: -1 });

export const RagConversation: Model<IRagConversation> =
  mongoose.models.RagConversation ||
  mongoose.model<IRagConversation>('RagConversation', RagConversationSchema);
