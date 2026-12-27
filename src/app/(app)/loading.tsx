export default function Loading() {
  return (
    <div className="space-y-4" aria-label="Loading">
      {[0, 1, 2].map((i) => (
        <div key={i} className="card h-28 animate-pulse" />
      ))}
    </div>
  );
}
