# QuizPulse — Real-Time Multiplayer Quiz Platform

A Kahoot!-inspired real-time multiplayer quiz application built with **Next.js 14 (App Router)**, **TypeScript**, **Tailwind CSS**, **Framer Motion**, **Socket.io**, **MongoDB + Mongoose**, and **Google Gemini (`gemini-2.5-flash`) / OpenAI (`gpt-4o-mini`)**.

## Quick Setup

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure environment variables:**
   Copy `.env.example` to `.env` and fill in your values:
   ```bash
   cp .env.example .env
   ```
   - `MONGODB_URI`: MongoDB Atlas connection string
   - `JWT_SECRET`: Strong random secret for HTTP-only JWT host sessions
   - `GEMINI_API_KEY` (or `OPENAI_API_KEY`): API key for the AI Quiz Builder

3. **Run in development:**
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000).

4. **Build & run in production:**
   ```bash
   npm run build
   npm start
   ```
