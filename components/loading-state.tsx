export function LoadingState() {
  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-4">
        {Array.from({ length: 8 }).map((_, index) => (
          <div className="h-28 animate-pulse rounded-lg border bg-white" key={index} />
        ))}
      </div>
      <div className="h-80 animate-pulse rounded-lg border bg-white" />
    </div>
  );
}
