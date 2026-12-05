import React, { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Badge,
  Card,
  EmptyState,
  ErrorState,
  PageHeader,
  ProgressBar,
  RichText,
  SectionHeader,
  Skeleton,
  Spinner,
} from "../components/ui/Primitives.jsx";
import Icon from "../components/ui/Icon.jsx";
import { getJSON, useEndpoint } from "../api.js";
import { useLive } from "../context/LiveContext.jsx";
import { fmtPct, fmtRelative } from "../lib/format.js";

const QUICK_QUERIES = ["memory leak heap", "database connection pool", "disk full logs", "CPU saturation traffic", "latency retry storm"];

const SECTION_ICONS = {
  symptoms: "activity",
  "root cause": "alertTriangle",
  resolution: "wrench",
  prevention: "shield",
  triage: "search",
  actions: "list",
};

function scoreTone(score) {
  if (score >= 0.5) return "ok";
  if (score >= 0.25) return "warn";
  return "neutral";
}

function IncidentCard({ incident, onOpen, compact = false }) {
  return (
    <article className={`incident-card ${compact ? "is-compact" : ""}`.trim()}>
      <div className="incident-card-top">
        <span className="incident-id">{incident.doc_id}</span>
        <Badge tone={incident.type === "runbook" ? "info" : "purple"}>{incident.type}</Badge>
        {incident.synthetic ? <Badge tone="purple">synthetic</Badge> : null}
        <span className={`match-pill tone-${scoreTone(incident.score)}`}>{Math.round(incident.score * 100)}% match</span>
      </div>
      <h3>{incident.title}</h3>
      {incident.section ? <div className="incident-section">{incident.section}</div> : null}
      <p className="incident-snippet">{incident.snippet}</p>
      <div className="incident-card-foot">
        <span className="tiny muted">
          <Icon name="link" size={12} /> {incident.source}
        </span>
        <button className="btn btn-ghost btn-sm" type="button" onClick={() => onOpen(incident.doc_id)}>
          View source <Icon name="arrowRight" size={13} />
        </button>
      </div>
      {incident.tags?.length ? (
        <div className="tag-row">
          {incident.tags.slice(0, 4).map((tag) => (
            <span className="tag" key={tag}>
              {tag}
            </span>
          ))}
        </div>
      ) : null}
      {!compact ? <ProgressBar value={incident.score * 100} tone={scoreTone(incident.score)} /> : null}
    </article>
  );
}

function IncidentDrawer({ docId, onClose }) {
  const { data: detail, loading, error, refresh } = useEndpoint(docId ? `/api/incidents/${encodeURIComponent(docId)}` : null, {
    enabled: Boolean(docId),
  });

  useEffect(() => {
    if (!docId) return undefined;
    const onKey = (event) => {
      if (event.key === "Escape") onClose();
    };
    document.body.classList.add("has-drawer");
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.classList.remove("has-drawer");
      window.removeEventListener("keydown", onKey);
    };
  }, [docId, onClose]);

  if (!docId) return null;

  return (
    <div className="drawer-layer" role="dialog" aria-modal="true" aria-label="Incident source detail">
      <button className="drawer-scrim" type="button" onClick={onClose} aria-label="Close incident details" />
      <aside className="drawer">
        <div className="drawer-head">
          <div>
            <span className="eyebrow">Retrieved source document</span>
            <h2>{detail?.title || docId}</h2>
            <div className="drawer-meta">
              <span className="incident-id">{docId}</span>
              {detail ? <Badge tone={detail.type === "runbook" ? "info" : "purple"}>{detail.type}</Badge> : null}
              {detail?.synthetic ? <Badge tone="purple">synthetic</Badge> : null}
            </div>
          </div>
          <button className="icon-btn" type="button" onClick={onClose} aria-label="Close">
            <Icon name="close" size={18} />
          </button>
        </div>
        <div className="drawer-body">
          {loading ? (
            <div className="drawer-loading">
              <Skeleton height={18} />
              <Skeleton height={64} />
              <Skeleton height={18} width="45%" />
              <Skeleton height={90} />
            </div>
          ) : error ? (
            <ErrorState title="Could not load document" message={error} onRetry={refresh} />
          ) : detail ? (
            <>
              <div className="drawer-source-row">
                <Icon name="link" size={14} />
                <span>{detail.source}</span>
              </div>
              {detail.tags?.length ? (
                <div className="tag-row">
                  {detail.tags.map((tag) => (
                    <span className="tag" key={tag}>
                      {tag}
                    </span>
                  ))}
                </div>
              ) : null}
              <div className="doc-sections">
                {detail.sections.map((section) => (
                  <section className="doc-section" key={section.section}>
                    <h3>
                      <Icon name={SECTION_ICONS[section.section.toLowerCase()] || "book"} size={16} /> {section.section}
                    </h3>
                    <RichText lines={section.text.split(/\r?\n/).filter(Boolean)} />
                  </section>
                ))}
              </div>
              <div className="citation-box">
                <Icon name="shield" size={16} />
                <div>
                  <strong>Citation</strong>
                  <p>
                    {docId} · {detail.title} · retrieved from <code>{detail.source}</code>. Synthetic corpus documents are clearly labelled and are not
                    production incident records.
                  </p>
                </div>
              </div>
            </>
          ) : null}
        </div>
      </aside>
    </div>
  );
}

export default function IncidentIntelligence() {
  const { prediction, status } = useLive();
  const { data: similar, loading: similarLoading, error: similarError, refresh: refreshSimilar } = useEndpoint("/api/incidents/similar?k=5", { interval: 30000 });
  const { data: library, loading: libraryLoading, error: libraryError } = useEndpoint("/api/incidents", { interval: 60000 });
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState({ loading: false, error: null, data: null });
  const [params, setParams] = useSearchParams();
  const selected = params.get("incident");

  const openIncident = (docId) => {
    const next = new URLSearchParams(params);
    next.set("incident", docId);
    setParams(next, { replace: false });
  };
  const closeIncident = () => {
    const next = new URLSearchParams(params);
    next.delete("incident");
    setParams(next, { replace: true });
  };

  const runSearch = async (value = query) => {
    const q = value.trim();
    if (q.length < 2) return;
    setQuery(q);
    setSearch({ loading: true, error: null, data: null });
    try {
      const data = await getJSON(`/api/incidents/search?q=${encodeURIComponent(q)}&k=8`);
      setSearch({ loading: false, error: null, data });
    } catch (error) {
      setSearch({ loading: false, error: error.message || "Search failed", data: null });
    }
  };

  const results = search.data?.results || [];
  const similarResults = similar?.results || [];
  const factors = prediction?.top_factors || [];
  const docs = library?.documents || [];
  const embedder = status?.embedder || "";
  const semantic = /minilm|sentence|transform/i.test(embedder);
  const indexed = status?.documents;

  const typeCounts = useMemo(() => {
    return docs.reduce(
      (acc, doc) => {
        acc[doc.type] = (acc[doc.type] || 0) + 1;
        return acc;
      },
      { postmortem: 0, runbook: 0 },
    );
  }, [docs]);

  return (
    <>
      <PageHeader
        eyebrow="Retrieval-augmented intelligence"
        title="AI Incident Intelligence"
        description="Search the operational knowledge base, inspect similar historical failures and trace every answer back to its source document."
        actions={
          <>
            <Badge tone="info" icon="search">RAG retrieval</Badge>
            <Badge tone={semantic ? "ok" : "neutral"} icon="layers">
              {semantic ? "Semantic embeddings" : "Lexical hashing embedder"}
            </Badge>
            <Badge tone="neutral">{indexed != null ? `${indexed} documents indexed` : "Index loading"}</Badge>
          </>
        }
      />

      <Card className="retrieval-hero">
        <div className="retrieval-query-block">
          <div className="eyebrow">Current-condition retrieval</div>
          <h2>Why the system resembles past incidents</h2>
          {factors.length ? (
            <>
              <p>
                The retriever translates the dominant ML risk factors into incident vocabulary, then searches the document corpus for the closest
                historical matches.
              </p>
              <div className="query-chip-row">
                {factors.map((factor) => (
                  <span className="query-chip" key={factor.metric}>
                    <Icon name="trendUp" size={13} /> {factor.label} · {fmtPct(factor.contribution * 100, 1)} risk pts
                  </span>
                ))}
              </div>
            </>
          ) : (
            <p className="muted">No dominant risk factors yet. Similar incidents will be retrieved after the model identifies a pattern.</p>
          )}
          <div className="retrieval-query-text">
            <span className="tiny muted">Generated retrieval query</span>
            <code>{similar?.query || "— waiting for risk factors —"}</code>
          </div>
        </div>
        <div className="retrieval-notes">
          <div>
            <Icon name="search" size={17} />
            <div>
              <strong>Top-k retrieval</strong>
              <span>Best matching chunk per document</span>
            </div>
          </div>
          <div>
            <Icon name="shield" size={17} />
            <div>
              <strong>Source-grounded</strong>
              <span>Every result carries a file reference</span>
            </div>
          </div>
          <div>
            <Icon name="info" size={17} />
            <div>
              <strong>Similarity, not proof</strong>
              <span>Use with the ML assessment and current metrics</span>
            </div>
          </div>
        </div>
      </Card>

      <Card>
        <SectionHeader
          title="Incident search"
          subtitle="Search symptoms, root causes, runbooks, tags and resolution language"
          icon="search"
          actions={<Badge tone="neutral">{results.length ? `${results.length} results` : "Top 8 results"}</Badge>}
        />
        <form
          className="search-form"
          onSubmit={(event) => {
            event.preventDefault();
            runSearch();
          }}
        >
          <div className="search-input-wrap">
            <Icon name="search" size={18} />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search the incident corpus, e.g. “connection pool exhaustion after deploy”"
              aria-label="Search incidents"
            />
            {query ? (
              <button
                className="icon-btn"
                type="button"
                onClick={() => {
                  setQuery("");
                  setSearch({ loading: false, error: null, data: null });
                }}
                aria-label="Clear search"
              >
                <Icon name="close" size={15} />
              </button>
            ) : null}
          </div>
          <button className="btn btn-primary" type="submit" disabled={search.loading || query.trim().length < 2}>
            {search.loading ? <Spinner size={15} /> : <Icon name="search" size={15} />} Search corpus
          </button>
        </form>
        <div className="quick-query-row">
          <span className="tiny muted">Try:</span>
          {QUICK_QUERIES.map((item) => (
            <button className="quick-query" type="button" key={item} onClick={() => runSearch(item)}>
              {item}
            </button>
          ))}
        </div>

        {search.loading ? (
          <div className="search-results-grid">
            <Skeleton height={170} />
            <Skeleton height={170} />
            <Skeleton height={170} />
          </div>
        ) : search.error ? (
          <ErrorState title="Search failed" message={search.error} onRetry={() => runSearch()} />
        ) : results.length ? (
          <>
            <div className="search-result-head">
              <span>
                Results for <strong>“{search.data.query}”</strong>
              </span>
              <span className="tiny muted">Ranked by embedding similarity with lexical fallback</span>
            </div>
            <div className="search-results-grid">
              {results.map((incident) => (
                <IncidentCard incident={incident} key={incident.doc_id} onOpen={openIncident} />
              ))}
            </div>
          </>
        ) : search.data ? (
          <EmptyState icon="search" title="No matching documents" description="Try broader operational language, a symptom or a component name." />
        ) : null}
      </Card>

      <div className="incident-main-grid">
        <Card className="span-7">
          <SectionHeader
            title="Similar historical incidents"
            subtitle="Retrieved automatically from the current ML risk pattern"
            icon="brain"
            actions={
              <button className="btn btn-ghost btn-sm" type="button" onClick={refreshSimilar} disabled={similarLoading}>
                <Icon name="refresh" size={13} className={similarLoading ? "spin" : ""} /> Refresh
              </button>
            }
          />
          {similarError ? (
            <ErrorState title="Similarity retrieval failed" message={similarError} onRetry={refreshSimilar} />
          ) : similarLoading && !similarResults.length ? (
            <div className="stack-skeleton">
              <Skeleton height={150} />
              <Skeleton height={150} />
            </div>
          ) : similarResults.length ? (
            <div className="incident-stack">
              {similarResults.map((incident) => (
                <IncidentCard incident={incident} key={incident.doc_id} onOpen={openIncident} compact />
              ))}
            </div>
          ) : (
            <EmptyState
              icon="checkCircle"
              title="No close historical match"
              description="This appears when the risk is low or no dominant metric is available. Use search to explore the knowledge base directly."
            />
          )}
        </Card>

        <Card className="span-5">
          <SectionHeader
            title="Document library"
            subtitle="Ground-truth sources available to the retriever"
            icon="book"
            actions={<Badge tone="neutral">{docs.length}</Badge>}
          />
          <div className="library-meta">
            <span>{typeCounts.postmortem || 0} postmortems</span>
            <span>{typeCounts.runbook || 0} runbooks</span>
            <span>{new Set(docs.flatMap((doc) => doc.tags || [])).size} unique tags</span>
          </div>
          {libraryError ? (
            <ErrorState title="Library unavailable" message={libraryError} />
          ) : libraryLoading && !docs.length ? (
            <div className="stack-skeleton">
              <Skeleton height={46} />
              <Skeleton height={46} />
              <Skeleton height={46} />
            </div>
          ) : docs.length ? (
            <div className="library-list">
              {docs.map((doc) => (
                <button className="library-row" type="button" key={doc.doc_id} onClick={() => openIncident(doc.doc_id)}>
                  <span className="library-id">{doc.doc_id}</span>
                  <span className="library-copy">
                    <strong>{doc.title}</strong>
                    <small>
                      {doc.type} · {doc.tags?.slice(0, 3).join(", ")}
                    </small>
                  </span>
                  <Icon name="chevronRight" size={15} />
                </button>
              ))}
            </div>
          ) : (
            <EmptyState compact icon="book" title="No documents indexed" description="Add markdown files to backend/data/incidents and restart the API." />
          )}
          <div className="card-note">
            <Icon name="info" size={14} /> The corpus is synthetic demo material. Add real postmortems with the required header format to improve retrieval.
          </div>
        </Card>
      </div>

      <div className="rag-pipeline-strip">
        <span className="rag-step">
          <Icon name="brain" size={15} /> ML risk factors
        </span>
        <Icon name="arrowRight" size={14} />
        <span className="rag-step">
          <Icon name="list" size={15} /> Query expansion
        </span>
        <Icon name="arrowRight" size={14} />
        <span className="rag-step">
          <Icon name="layers" size={15} /> {embedder || "Embedding"}
        </span>
        <Icon name="arrowRight" size={14} />
        <span className="rag-step">
          <Icon name="book" size={15} /> Top-k source chunks
        </span>
        <Icon name="arrowRight" size={14} />
        <span className="rag-step">
          <Icon name="sparkles" size={15} /> Cited AI guidance
        </span>
        <span className="rag-updated">{similarResults.length ? `Updated ${fmtRelative(Date.now() / 1000)}` : "Waiting for a risk pattern"}</span>
      </div>

      <IncidentDrawer docId={selected} onClose={closeIncident} />
    </>
  );
}
