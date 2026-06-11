# JuliusNL Frontend: Next.js Client

This is the interactive web client for the JuliusNL application. It is built using Next.js 16, React 19, TypeScript, and Tailwind CSS.

---

## 🎨 Features

* **Interactive Chat Console:** Sleek glassmorphic chat interface with smooth scrolling, visual loaders, and real-time state feedback.
* **SQL Output View:** Formats output data frames as responsive HTML tables with inline code blocks, copy actions, and visual metrics.
* **SQL Editor:** Allows developers or analysts to edit and run the generated SQL query directly from the client.
* **Database Connection Manager:** Intuitive database form to set up Postgres, MySQL, and SQLite connections.
* **CSV Uploader:** Drag-and-drop or select CSV files to be uploaded and transformed into SQL tables on the server side.
* **Global App Settings:** Toggle settings panel to enter or persist the Google Gemini API key.
* **Visual Chart Rendering:** Serves and displays matplotlib/seaborn plots generated dynamically by the backend.

---

## 🛠️ Development Server

First, install dependencies:
```bash
npm install
```

Then, run the local development server:
```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

---

## 📦 Key Dependencies

* **Next.js 16 & React 19** — Foundation frameworks.
* **lucide-react** — Modern, clean icon library.
* **react-markdown** — Renders markdown responses with code, tables, lists, and links.
* **canvas-confetti** — Provides visual celebration micro-interactions when actions succeed.
* **tailwindcss** — Utility-first styling with custom glassmorphism components.
