import { SUGGESTIONS } from "../config";

export function EmptyState({ onPick }: { onPick: (prompt: string) => void }) {
  return (
    <div className="empty">
      <h1 className="headline">Come posso aiutarti?</h1>
      <p className="lead">Chiedimi qualsiasi cosa.</p>
      <ul className="suggestions">
        {SUGGESTIONS.map((s, i) => (
          <li key={s.title} style={{ animationDelay: `${120 + i * 60}ms` }}>
            <button type="button" className="card suggestion" onClick={() => onPick(s.prompt)}>
              <span className="suggestion-title">{s.title}</span>
              <span className="suggestion-text">{s.prompt}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
