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

2. Unzip the FFU files into [data](data).
3. Start the backend ([Convex](https://docs.convex.dev)) and leave it running. The first run asks whether to log in or to run locally without an account; either works.

```bash
npx convex dev
```

4. In a second terminal, give the backend your API key and start the frontend:

```bash
npx convex env set OPENAI_API_KEY your-key-here
npm run dev
```

5. Open `http://localhost:5173`, click `Process FFU`, then start chatting.

The backend is in [convex](convex), the frontend is [src/main.tsx](src/main.tsx).
