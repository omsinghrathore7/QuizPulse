import mongoose, { Document, Model, Schema } from 'mongoose';

export type RagSupportedFileType =
  | 'pdf'
  | 'doc'
  | 'docx'
  | 'txt'
  | 'md'
  | 'csv'
  | 'xls'
  | 'xlsx'
  | 'ppt'
  | 'pptx'
  | 'image';

export interface IRagDocument extends Document {
  ownerId: string;
  filename: string;
  fileType: RagSupportedFileType;
  sizeBytes: number;
  pageCount: number;
  chunkCount: number;
  totalChars: number;
  vectorDimensions: number;
  previewText: string;
  previewImageDataUrl?: string;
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
      enum: ['pdf', 'doc', 'docx', 'txt', 'md', 'csv', 'xls', 'xlsx', 'ppt', 'pptx', 'image'],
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
    previewImageDataUrl: {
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
