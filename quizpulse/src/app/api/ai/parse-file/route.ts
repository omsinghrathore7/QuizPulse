import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { MAX_UPLOAD_BYTES, parseUploadedDocument } from '@/lib/fileParser';

export async function POST(req: NextRequest) {
  const { errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;

  try {
    const formData = await req.formData();
    const file = formData.get('file');
    const mode = String(formData.get('mode') || 'ai-quiz');

    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: 'Please upload a valid file.' },
        { status: 400 }
      );
    }

    if (file.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json(
        { error: 'File exceeds maximum allowed size of 20 MB.' },
        { status: 413 }
      );
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const result = await parseUploadedDocument(file.name, buffer, {
      skipRelevanceCheck: mode === 'attachment',
    });

    return NextResponse.json(result);
  } catch (err) {
    console.error('POST /api/ai/parse-file error:', err);
    const msg =
      err instanceof Error ? err.message : 'Failed to parse uploaded document.';
    const isInvalidContent = msg.startsWith('Invalid ');
    return NextResponse.json(
      { error: msg },
      { status: isInvalidContent ? 422 : 400 }
    );
  }
}
