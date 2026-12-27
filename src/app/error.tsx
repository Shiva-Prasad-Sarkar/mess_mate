"use client";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="mx-auto max-w-sm px-6 py-20 text-center">
      <h1 className="text-xl font-bold">Something went wrong</h1>
      <p className="muted mt-2">Check your internet connection and try again.</p>
      <button type="button" className="btn btn-primary mt-6" onClick={reset}>
        Try again
      </button>
    </div>
  );
}
