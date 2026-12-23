# ResearchX AI – Multi-Agent Scientific Research Platform

ResearchX AI is a state-of-the-art multi-agent research automation and workspace platform designed to help researchers plan, synthesize, hypothesize, experiment, validate, and report on scientific projects with precision.

## Key Features

1. **Seven-Agent Research Orchestration**:
   - **Research Lead Agent**: Decomposes user research questions into structured subtask assignments.
   - **Literature Research Agent**: Conducts grounded academic literature reviews with source verification and web search grounding.
   - **Data Analysis Agent**: Interprets CSV dataset profiles, missing values, descriptive statistics, and OLS regression results.
   - **Hypothesis Lab**: Formulates falsifiable null ($H_0$) and alternative ($H_1$) hypotheses and variables.
   - **Experiment Planning Agent**: Designs reproducible evaluation protocols with strict data leakage prevention.
   - **Validation & Critical Review Agent (Critic)**: Automatically audits scientific rigor, statistical claims, and citation grounding.
   - **Scientific Writing & Reporting Agent**: Assembles structured markdown research reports complete with provenance banners.
2. **Flexible AI Provider Integration**:
   - **Groq API**: High-speed OpenAI-compatible inference using `openai/gpt-oss-20b` or Llama models (securely proxied server-side).
   - **Google Gemini**: Cloud API with web search grounding and multimodal PDF extraction.
   - **Ollama**: Free local OpenAI-compatible inference (`qwen2.5:1.5b`).
3. **Research Workspace & Document Management**:
   - Centralized project storage backed by Firebase Firestore.
   - PDF, DOCX, and CSV document parsing, previewing, and automated paper extraction.
4. **Interactive AI Research Chat**:
   - Context-aware streaming assistant grounded in active project state.

## Architecture

- **Frontend**: React, Vite, Tailwind CSS, Lucide icons, ReactMarkdown.
- **Backend**: Node.js, Express, Server-Sent Events (SSE) streaming API, Zod validation.
- **Database & Auth**: Firebase Firestore (secure tenant isolation) and Google OAuth authentication.

## Installation & Configuration

1. Clone the repository and install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env` and configure your API keys:
   ```bash
   cp .env.example .env
   ```
   *Note: Never expose API keys in frontend code. All provider keys (`GROQ_API_KEY`, `GEMINI_API_KEY`) are kept strictly server-side.*

## Running the Application

- **Development Mode**:
  ```bash
  npm run dev
  ```
- **Production Build & Start**:
  ```bash
  npm run build
  npm start
  ```
live website https://researchx-ai-5886.ai.studio/
