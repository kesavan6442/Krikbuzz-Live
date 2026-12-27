export default function Loading({ message = "Loading..." }) {
  return (
    <div
      className="d-flex flex-column align-items-center justify-content-center py-5"
      role="status"
      aria-live="polite"
    >
      <div className="spinner-border text-primary mb-2" aria-hidden="true" />
      <span className="kb-muted small">{message}</span>
    </div>
  );
}
