# FFU Analyzer

You should already have received:
- the assignment brief by email
- your personal OpenAI API key
- a zipped FFU document set

Requirements: Node 24+.

## Getting Started

1. Install dependencies:

```bash
npm install
```

2. Start the backend ([Convex](https://docs.convex.dev)) and leave it running. The first run asks whether to log in or to run locally without an account; either works.

```bash
npx convex dev
```

3. In a second terminal, give the backend your API key and start the frontend:

```bash
npx convex env set OPENAI_API_KEY your-key-here
npm run dev
```

4. Open `http://localhost:5173`, choose the FFU PDFs, click `Process FFU`, then start chatting.

The browser uploads the PDFs. A deployment does not need a `data/` folder at build time.

The backend is in [convex](convex), the frontend is [src/main.tsx](src/main.tsx).
