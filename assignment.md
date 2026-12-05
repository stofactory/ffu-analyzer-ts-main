Home Assignment

Context
The assignment is designed to reflect how Brickanta builds AI-powered tools for the
Swedish construction industry. You will be improving a small, existing application and
making product decisions.

The Task
Your core task is to take a simple working web application, the FFU Analyzer, and improve
it in a way that makes it meaningfully better.

The Setup
App: A simple FFU Analyzer web app built in TypeScript: a React + Vite frontend with
Convex as the backend (database, file storage and server functions), the same kind of
setup we use in our own product.
Functionality: It processes Swedish tender documents (förfrågningsunderlag) and
allows users to chat with them through a Large Language Model (LLM).
Resources Provided: Repository zip, a sample FFU package (ZIP), and an OpenAI API
key. Setup steps are in the repository README.

Scope - What to Build
The scope is intentionally open to allow you to play to your strengths. You are free to take
it in any direction, with a focus on your judgment and impact.
A few idea directions to spark ideas:
If you lean Frontend / Product / Design:
Implement a document viewer with clear links between chat answers and the
source text.
Create an overview to make dense FFUs easier to navigate and understand.
Add features to highlight key information (requirements, risks, deadlines).
Improve the presentation of chat answers and findings for better scanning and
usability.

Page 1 of 2

Make general UI improvements for clarity, speed, and trustworthiness.
Multi-modal support
If you lean AI / Backend / Infra:
Implement better retrieval methods (e.g., chunking, embeddings, or hybrid
search) instead of passing full files directly.
Develop an evaluation setup to check the LLM's answer correctness for FFU
questions.
Add features like streaming responses, observability, or structured extraction of
key requirements.
Latency improvements and context optimization
Multi-modal support

Constraints & Submission
Time: Spend part of the weekend on it, keeping the scope realistic.
Quality: Prioritize the quality of your solution over breadth of features.
Deployment: Deploy the application somewhere we can access and test (e.g., the
backend on Convex and the frontend on Vercel).
Documentation: Add a short README section covering:
What you built.
Why you chose to build it.
What you would do next if you had more time.

Deliverables
1. A link to repository.
a. If you want to keep it private, invite LinusBF & carljohan on Github as a
collaborator
2. A link to the deployed application.
