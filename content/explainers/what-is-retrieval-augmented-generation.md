---
title: "What is Retrieval-Augmented Generation (RAG)?"
description: "A practical guide to RAG — how it works, why it matters for enterprise AI, and how South African companies are using it to build smarter systems."
date: 2026-03-26
author: "Craig Leppan"
access_tier: "free"
topics: ["ai", "rag", "llm", "enterprise"]
industries: ["technology", "finance", "professional-services"]
difficulty: "intermediate"
preview_sections: 3
toc: true
draft: false
---

## The problem with LLMs alone

Large language models are impressive, but they have a fundamental limitation: they only know what was in their training data. Ask an LLM about your company's internal policies, latest sales figures, or proprietary research, and it will either hallucinate an answer or admit it doesn't know.

For South African enterprises sitting on decades of institutional knowledge — locked in SharePoint, legacy databases, and email threads — this is a dealbreaker.

## What RAG actually does

Retrieval-Augmented Generation solves this by combining two steps:

1. **Retrieval**: When a user asks a question, the system first searches your own data sources (documents, databases, APIs) for relevant information.
2. **Generation**: The retrieved context is passed to the LLM alongside the question. The model generates its answer based on your actual data, not just its training.

The result: an AI that speaks with authority about *your* business, grounded in *your* data.

{{< callout type="tip" title="Think of it this way" >}}
If an LLM is a brilliant consultant who just arrived and knows nothing about your company, RAG is handing them the right files before each meeting.
{{< /callout >}}

## How the architecture works

A typical RAG pipeline has four components:

**Document ingestion** — Your content (PDFs, web pages, database records) is split into chunks and converted into numerical representations called embeddings. These are stored in a vector database.

**Query processing** — When a user asks a question, it's also converted into an embedding. The vector database finds the chunks most semantically similar to the question.

**Context assembly** — The top-matching chunks are assembled into a prompt alongside the user's question and any system instructions.

**Generation** — The LLM receives this enriched prompt and generates an answer that's grounded in the retrieved context.

{{< gated tier="email" >}}

## Implementation patterns for SA enterprises

### Pattern 1: Internal knowledge base

Standard Bank's innovation team has prototyped RAG systems that sit on top of their compliance documentation. Instead of analysts spending hours searching through regulatory updates, they query a natural language interface that retrieves the relevant sections and summarises the implications.

The architecture is straightforward:

```
Documents → Chunking → Embeddings → Vector DB (Pinecone/Weaviate)
                                          ↓
User query → Embedding → Similarity search → Context + Query → LLM → Answer
```

### Pattern 2: Customer-facing support

Discovery Health has explored using RAG to power member-facing support tools. The system retrieves from the specific plan documentation relevant to that member, ensuring answers reflect their actual benefits rather than generic information.

Key consideration for SA: data residency. If you're storing embeddings of sensitive data, you need to understand where that vector database lives. Most major providers now offer regional hosting, but verify this for POPIA compliance.

### Pattern 3: Document analysis at scale

For professional services firms — and South Africa has no shortage of law firms, audit houses, and consultancies — RAG enables rapid analysis across large document sets. Imagine querying across every contract your firm has ever reviewed to find specific clause patterns.

### Cost reality check

Running RAG in production isn't free. Here's a rough cost breakdown for a mid-size deployment:

| Component | Monthly cost (ZAR) |
|---|---|
| Vector database (managed) | R 3,000 – R 15,000 |
| LLM API calls (GPT-4 / Claude) | R 5,000 – R 50,000 |
| Embedding generation | R 500 – R 3,000 |
| Compute (ingestion pipeline) | R 2,000 – R 8,000 |

The range depends heavily on query volume and document corpus size. Start small — a focused RAG system on a specific knowledge domain is more valuable than a sprawling one that's mediocre at everything.

## Common pitfalls

**Chunking strategy matters more than model choice.** If your documents are split poorly, the retrieval step will return irrelevant context, and even the best LLM can't fix that.

**Don't skip evaluation.** Build a test set of questions with known correct answers. Measure retrieval accuracy (are the right chunks being found?) and generation accuracy (is the final answer correct?) separately.

**Embedding drift is real.** As your document corpus grows and changes, older embeddings may become stale. Plan for periodic re-indexing.

{{< /gated >}}

## Where to start

If you're considering RAG for your organisation, start with a single, well-defined use case where you have a clear document corpus and measurable success criteria. Internal IT support documentation is a classic first target — it's low-risk, high-volume, and easy to measure improvement.

The technology is mature enough for production use today. The challenge isn't the AI — it's the data preparation, access controls, and change management that come with any enterprise deployment.
