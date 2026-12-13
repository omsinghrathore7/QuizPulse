import mongoose from 'mongoose';

interface MongooseCache {
  conn: typeof mongoose | null;
  promise: Promise<typeof mongoose> | null;
}

declare global {
  // eslint-disable-next-line no-var
  var _mongooseCache: MongooseCache | undefined;
}

const cached: MongooseCache = global._mongooseCache ?? {
  conn: null,
  promise: null,
};

if (!global._mongooseCache) {
  global._mongooseCache = cached;
}

export function isAtlasUri(uri: string): boolean {
  return uri.startsWith('mongodb+srv://') || uri.includes('.mongodb.net');
}

export function validateMongoUri(uri?: string): string {
  if (!uri || !uri.trim()) {
    throw new Error(
      'MONGODB_URI is not defined. Add your MongoDB Atlas connection string to .env.'
    );
  }
  if (
    uri.includes('<username>') ||
    uri.includes('<password>') ||
    uri.includes('<db_username>') ||
    uri.includes('<db_password>')
  ) {
    throw new Error(
      'MONGODB_URI still contains placeholder credentials (<db_username>/<db_password>). Replace them with your MongoDB Atlas database user credentials in .env.'
    );
  }
  return uri.trim();
}

/**
 * Establishes and caches a MongoDB / MongoDB Atlas connection across
 * Next.js hot reloads and the unified Socket.io server.
 */
export async function connectDB(): Promise<typeof mongoose> {
  const mongoUri = validateMongoUri(process.env.MONGODB_URI);

  if (cached.conn && mongoose.connection.readyState === 1) {
    return cached.conn;
  }

  if (!cached.promise) {
    const atlas = isAtlasUri(mongoUri);
    cached.promise = mongoose
      .connect(mongoUri, {
        bufferCommands: false,
        maxPoolSize: 10,
        minPoolSize: 1,
        serverSelectionTimeoutMS: 8000,
        socketTimeoutMS: 45000,
        ...(atlas
          ? {
              serverApi: {
                version: '1',
                deprecationErrors: true,
              },
            }
          : {}),
      })
      .then((mongooseInstance) => mongooseInstance);
  }

  try {
    cached.conn = await cached.promise;
  } catch (error) {
    cached.promise = null;
    throw error;
  }

  return cached.conn;
}

export async function pingDB(): Promise<{
  connected: boolean;
  provider: 'mongodb-atlas' | 'mongodb';
  dbName: string;
  latencyMs: number;
}> {
  const start = Date.now();
  const conn = await connectDB();
  const db = conn.connection.db;
  if (!db) {
    throw new Error('MongoDB database handle is not initialized.');
  }
  await db.admin().ping();
  const latencyMs = Date.now() - start;
  return {
    connected: conn.connection.readyState === 1,
    provider: isAtlasUri(process.env.MONGODB_URI || '')
      ? 'mongodb-atlas'
      : 'mongodb',
    dbName: db.databaseName,
    latencyMs,
  };
}
