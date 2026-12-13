import mongoose, { Document, Model, Schema } from 'mongoose';

export interface IRagDocument extends Document {
  ownerId: string;
  filename: string;
  fileType: 'pdf' | 'docx' | 'txt';
  sizeBytes: number;
  pageCount: number;
  chunkCount: number;
  totalChars: number;
  vectorDimensions: number;
  previewText: string;
  status: 'processing' | 'ready' | 'failed';
  createdAt: Date;
  updatedAt: Date;
}

const RagDocumentSchema = new Schema<IRagDocument>(
  {
    ownerId: {
      type: String,
      required: true,
      index: true,
    },
    filename: {
      type: String,
      required: true,
      trim: true,
      maxlength: 255,
    },
    fileType: {
      type: String,
      enum: ['pdf', 'docx', 'txt'],
      required: true,
    },
    sizeBytes: {
      type: Number,
      required: true,
    },
    pageCount: {
      type: Number,
      default: 1,
    },
    chunkCount: {
      type: Number,
      default: 0,
    },
    totalChars: {
      type: Number,
      default: 0,
    },
    vectorDimensions: {
      type: Number,
      default: 768,
    },
    previewText: {
      type: String,
      default: '',
    },
    status: {
      type: String,
      enum: ['processing', 'ready', 'failed'],
      default: 'ready',
    },
  },
  {
    timestamps: true,
    collection: 'rag_documents',
  }
);

RagDocumentSchema.index({ ownerId: 1, createdAt: -1 });

export const RagDocument: Model<IRagDocument> =
  mongoose.models.RagDocument ||
  mongoose.model<IRagDocument>('RagDocument', RagDocumentSchema);
