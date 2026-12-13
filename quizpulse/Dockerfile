FROM node:22-bookworm-slim

WORKDIR /app

# Install Python 3 + venv for the embedded FastAPI RAG AI service
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    python3-pip \
    python3-venv \
    ca-certificates \
  && rm -rf /var/lib/apt/lists/*

# Install Python RAG dependencies into ai_service/.venv
COPY ai_service/requirements.txt ./ai_service/requirements.txt
RUN python3 -m venv /app/ai_service/.venv \
  && /app/ai_service/.venv/bin/pip install --no-cache-dir -r /app/ai_service/requirements.txt

# Install Node.js dependencies and copy application source
COPY package.json package-lock.json ./
RUN npm ci

COPY . .

# Build Next.js + Express/Socket.IO server
RUN npm run build

ENV NODE_ENV=production
EXPOSE 3000

CMD ["npm", "run", "start"]
